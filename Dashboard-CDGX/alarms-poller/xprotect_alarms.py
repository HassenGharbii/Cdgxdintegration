"""Polls Milestone XProtect for camera alarms and upserts them into the
`camera_alarms` table, matched to the `equipements` inventory by IP.

NOT YET VERIFIED AGAINST A REAL XPROTECT SERVER — no credentials/server were
available while building this. The auth flow (IDP token endpoint, password
grant, client_id "GrantValidatorClient") matches Milestone's documented
REST API pattern, and the endpoint paths/field names below are the standard
XProtect REST Configuration/Alarm API shape — but XProtect versions differ,
so confirm XPROTECT_ALARMS_PATH / XPROTECT_CAMERAS_PATH and the field names
in `_map_alarm` / `_camera_ip` against the real server's API docs
(https://<server>/api/rest/v1/swagger or /v2/swagger usually has this) once
reachable, and adjust.

Defaults to XPROTECT_SIMULATE=true (fake alarms on real equipment IPs) so
the rest of the pipeline (DB, backend, dashboard) can be built and demoed
before real credentials exist. Set XPROTECT_SIMULATE=false once configured.
"""

import os
import random
import re
import time
import uuid
from datetime import datetime, timedelta

import psycopg2
import psycopg2.extras
import requests

DB_HOST = os.getenv('POSTGRES_HOST', 'localhost')
DB_PORT = os.getenv('POSTGRES_PORT', '5432')
DB_NAME = os.getenv('POSTGRES_DB', 'cdgxpress')
DB_USER = os.getenv('POSTGRES_USER', 'cdgxpress_user')
DB_PASSWORD = os.getenv('POSTGRES_PASSWORD', 'password')

XPROTECT_SIMULATE = os.getenv('XPROTECT_SIMULATE', 'true').lower() == 'true'
XPROTECT_BASE_URL = os.getenv('XPROTECT_BASE_URL', 'https://xprotect.local')
XPROTECT_TOKEN_URL = os.getenv('XPROTECT_TOKEN_URL', f'{XPROTECT_BASE_URL}/IDP/connect/token')
XPROTECT_CLIENT_ID = os.getenv('XPROTECT_CLIENT_ID', 'GrantValidatorClient')
XPROTECT_USERNAME = os.getenv('XPROTECT_USERNAME', '')
XPROTECT_PASSWORD = os.getenv('XPROTECT_PASSWORD', '')
XPROTECT_ALARMS_PATH = os.getenv('XPROTECT_ALARMS_PATH', '/api/rest/v1/alarms')
XPROTECT_CAMERAS_PATH = os.getenv('XPROTECT_CAMERAS_PATH', '/api/rest/v1/cameras')
XPROTECT_VERIFY_SSL = os.getenv('XPROTECT_VERIFY_SSL', 'false').lower() == 'true'

POLL_INTERVAL = int(os.getenv('ALARM_POLL_INTERVAL', '15'))
CAMERA_CACHE_REFRESH_CYCLES = 20  # re-resolve camera->IP mapping every N cycles
ALARM_DEBUG = os.getenv('ALARM_DEBUG', 'true').lower() == 'true'  # verbose per-cycle/raw logging

# The server appears to page list responses (observed cap ~100 items) even
# though {"array": [...]} carries no visible pagination metadata. Milestone's
# REST API uses OData-style ?skip=&top= for paging — page through until a
# short page comes back. MAX_PAGES is a safety net in case paging params
# are silently ignored (would otherwise loop forever re-fetching page 1).
XPROTECT_PAGE_SIZE = int(os.getenv('XPROTECT_PAGE_SIZE', '100'))
XPROTECT_MAX_PAGES = int(os.getenv('XPROTECT_MAX_PAGES', '50'))


def connect_with_retry():
    while True:
        try:
            conn = psycopg2.connect(host=DB_HOST, port=DB_PORT, dbname=DB_NAME, user=DB_USER, password=DB_PASSWORD)
            print("Connexion PostgreSQL etablie.")
            return conn
        except Exception as e:
            print(f"Connexion impossible : {e}. Nouvelle tentative dans 5s...")
            time.sleep(5)


def upsert_alarms(conn, alarms):
    if not alarms:
        return
    with conn.cursor() as cur:
        psycopg2.extras.execute_batch(cur, """
            INSERT INTO camera_alarms
                (source_alarm_id, ip, camera_name, alarm_type, message, priority, state, triggered_at, raw)
            VALUES
                (%(source_alarm_id)s, %(ip)s, %(camera_name)s, %(alarm_type)s, %(message)s,
                 %(priority)s, %(state)s, %(triggered_at)s, %(raw)s)
            ON CONFLICT (source_alarm_id) DO UPDATE SET
                state = EXCLUDED.state,
                message = EXCLUDED.message,
                priority = EXCLUDED.priority,
                raw = EXCLUDED.raw
        """, alarms)
        conn.commit()


# ─── Real XProtect client ─────────────────────────────────────────────────

class XProtectClient:
    def __init__(self):
        self._token = None
        self._token_expiry = datetime.min

    def _authenticate(self):
        resp = requests.post(
            XPROTECT_TOKEN_URL,
            data={
                'grant_type': 'password',
                'username': XPROTECT_USERNAME,
                'password': XPROTECT_PASSWORD,
                'client_id': XPROTECT_CLIENT_ID,
            },
            verify=XPROTECT_VERIFY_SSL,
            timeout=10,
        )
        if ALARM_DEBUG:
            print(f"[DEBUG] POST {XPROTECT_TOKEN_URL} -> {resp.status_code}: {resp.text[:300]}")
        resp.raise_for_status()
        data = resp.json()
        self._token = data['access_token']
        self._token_expiry = datetime.now() + timedelta(seconds=data.get('expires_in', 3600) - 60)

    def _headers(self):
        if self._token is None or datetime.now() >= self._token_expiry:
            self._authenticate()
        return {'Authorization': f'Bearer {self._token}'}

    def _get_array(self, path, debug_chars=500):
        """This server wraps every list response as {"array": [...]} and
        appears to cap each response at ~100 items. Pages through with
        OData-style ?skip=&top= (Milestone's documented convention) until a
        short page comes back, capped at XPROTECT_MAX_PAGES as a safety net
        in case those params turn out to be ignored."""
        url = f'{XPROTECT_BASE_URL}{path}'
        sep = '&' if '?' in path else '?'
        items = []
        seen = set()
        for page in range(XPROTECT_MAX_PAGES):
            skip = page * XPROTECT_PAGE_SIZE
            page_url = f'{url}{sep}skip={skip}&top={XPROTECT_PAGE_SIZE}'
            resp = requests.get(page_url, headers=self._headers(), verify=XPROTECT_VERIFY_SSL, timeout=10)
            if ALARM_DEBUG:
                print(f"[DEBUG] GET {page_url} -> {resp.status_code}: {resp.text[:debug_chars]}")
            resp.raise_for_status()
            batch = resp.json().get('array', [])
            # This server ignores skip/top and returns the same first page every
            # time: stop as soon as a page brings nothing new, instead of
            # re-fetching it XPROTECT_MAX_PAGES times every cycle.
            fresh = [x for x in batch if x.get('id') not in seen]
            seen.update(x.get('id') for x in fresh)
            items.extend(fresh)
            if len(batch) < XPROTECT_PAGE_SIZE or not fresh:
                break
        else:
            print(f"[WARN] Hit XPROTECT_MAX_PAGES ({XPROTECT_MAX_PAGES}) paging {path} — "
                  f"either raise it or the skip/top params aren't being honored (check for duplicate items).")
        return items

    def get_hardware(self):
        """{hardware_id: ip}. Hardware objects carry the device address; a
        camera references one via hardwareId (or similar) — confirm the
        exact linking field once we see a full camera object."""
        hardware = {}
        for hw in self._get_array('/api/rest/v1/hardware', debug_chars=1500):
            address = hw.get('address', '')
            ip_match = re.search(r'\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}', address)
            if ip_match:
                hardware[hw.get('id')] = ip_match.group(0)
        return hardware

    def get_cameras(self):
        """Returns {camera_id: {"ip": ..., "name": ...}}."""
        hardware_ips = self.get_hardware()
        cameras = {}
        for cam in self._get_array(XPROTECT_CAMERAS_PATH, debug_chars=1500):
            hardware_id = cam.get('hardwareId') or cam.get('recorderId') or cam.get('parentId')
            cameras[cam.get('id')] = {
                'ip': hardware_ips.get(hardware_id),
                'name': cam.get('name') or cam.get('displayName'),
            }
        return cameras

    def get_alarms(self):
        return self._get_array(XPROTECT_ALARMS_PATH)


def _map_alarm(raw_alarm, camera_lookup):
    # source looks like "cameras/<guid>" — the part after the slash is the camera id.
    source = raw_alarm.get('source') or ''
    source_id = source.split('/')[-1] if '/' in source else source
    camera = camera_lookup.get(source_id, {})

    priority = raw_alarm.get('priority') or {}
    state = raw_alarm.get('state') or {}

    triggered_raw = raw_alarm.get('time') or raw_alarm.get('lastUpdatedTime')
    try:
        triggered_at = datetime.fromisoformat(triggered_raw.replace('Z', '+00:00')) if triggered_raw else datetime.now()
    except ValueError:
        triggered_at = datetime.now()

    return {
        'source_alarm_id': str(raw_alarm.get('id')),
        'ip': camera.get('ip'),
        'camera_name': camera.get('name'),
        'alarm_type': raw_alarm.get('category') or raw_alarm.get('name'),
        'message': raw_alarm.get('message') or raw_alarm.get('name'),
        'priority': priority.get('name', ''),
        'state': state.get('name', 'New'),
        'triggered_at': triggered_at,
        'raw': psycopg2.extras.Json(raw_alarm),
    }


def run_real_cycle(client, camera_cache):
    raw_alarms = client.get_alarms()
    print(f"XProtect: {len(camera_cache)} cameras cached, {len(raw_alarms)} alarm(s) returned this cycle.")
    return [_map_alarm(a, camera_cache) for a in raw_alarms]


# ─── Simulation mode (no XProtect server needed) ──────────────────────────

ALARM_TYPES = ['Perte de signal', 'Détection de mouvement', 'Sabotage caméra', 'Enregistrement interrompu']
PRIORITIES = ['Faible', 'Moyenne', 'Critique']

_open_sim_alarms = []


def get_equipment_ips(conn):
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute("SELECT ip, name FROM equipements WHERE active = true ORDER BY id")
        rows = cur.fetchall()
    if rows:
        return rows
    # Fresh install, nothing in `equipements` yet — fall back to a plausible sample.
    return [{'ip': f'10.136.115.{60 + i}', 'name': f'Camera {i + 1}'} for i in range(16)]


def run_simulated_cycle(conn):
    equipment = get_equipment_ips(conn)
    alarms = []

    # Maybe raise a new alarm this cycle.
    if random.random() < 0.4:
        eq = random.choice(equipment)
        alarm_id = str(uuid.uuid4())
        alarm = {
            'source_alarm_id': alarm_id,
            'ip': eq['ip'],
            'camera_name': eq['name'],
            'alarm_type': random.choice(ALARM_TYPES),
            'message': f"{random.choice(ALARM_TYPES)} sur {eq['name']}",
            'priority': random.choice(PRIORITIES),
            'state': 'New',
            'triggered_at': datetime.now(),
            'raw': psycopg2.extras.Json({'simulated': True}),
        }
        alarms.append(alarm)
        _open_sim_alarms.append(alarm_id)

    # Maybe close an older simulated alarm.
    if _open_sim_alarms and random.random() < 0.3:
        closing_id = _open_sim_alarms.pop(0)
        alarms.append({
            'source_alarm_id': closing_id,
            'ip': None, 'camera_name': None, 'alarm_type': None, 'message': None, 'priority': None,
            'state': 'Closed',
            'triggered_at': datetime.now(),
            'raw': psycopg2.extras.Json({'simulated': True, 'closed': True}),
        })
        # ON CONFLICT UPDATE only touches state/message/priority/raw, so the
        # NULLs above would wipe the original row's info — refetch instead.
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("SELECT ip, camera_name, alarm_type FROM camera_alarms WHERE source_alarm_id = %s", (closing_id,))
            existing = cur.fetchone()
        if existing:
            alarms[-1].update(existing)
            alarms[-1]['message'] = f"{alarms[-1]['alarm_type']} résolue sur {alarms[-1]['camera_name']}"

    return alarms


def main():
    conn = connect_with_retry()
    client = None if XPROTECT_SIMULATE else XProtectClient()
    camera_cache = {}
    cycle = 0

    mode = "SIMULATE (fake alarms)" if XPROTECT_SIMULATE else f"real ({XPROTECT_BASE_URL})"
    print(f"XProtect alarms poller starting — mode: {mode}")

    try:
        while True:
            try:
                if XPROTECT_SIMULATE:
                    alarms = run_simulated_cycle(conn)
                else:
                    if cycle % CAMERA_CACHE_REFRESH_CYCLES == 0:
                        camera_cache = client.get_cameras()
                    alarms = run_real_cycle(client, camera_cache)
                upsert_alarms(conn, alarms)
                if alarms:
                    print(f"{len(alarms)} alarme(s) mise(s) a jour.")
            except psycopg2.OperationalError:
                print("Perte de connexion DB, reconnexion...")
                conn = connect_with_retry()
            except requests.RequestException as e:
                print(f"Erreur XProtect (reseau/HTTP): {e}")
            except Exception as e:  # noqa: BLE001 - keep the poller alive, surface unexpected shapes/fields
                import traceback
                print(f"Erreur inattendue dans le cycle (probablement un champ/chemin d'API a ajuster): {e}")
                traceback.print_exc()
            cycle += 1
            time.sleep(POLL_INTERVAL)
    except KeyboardInterrupt:
        print("\nArret demande.")
    finally:
        conn.close()


if __name__ == '__main__':
    main()

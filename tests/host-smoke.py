"""Run against an isolated, local DSH instance started with mock-cli.cjs."""
import http.cookiejar
import json
import re
import sys
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, ProxyHandler, HTTPCookieProcessor, build_opener

origin = 'http://127.0.0.1:3187'
log = Path(sys.argv[1])
opener = build_opener(ProxyHandler({}), HTTPCookieProcessor(http.cookiejar.CookieJar()))
for _ in range(20):
    match = re.search(re.escape(origin) + r'/\?token=[A-Za-z0-9_-]+', log.read_text(errors='replace'))
    if match:
        with opener.open(match.group(0), timeout=5) as response:
            html = response.read().decode()
            assert response.status == 200
        assert '@relay-lab/dsh-dual-agent' in html, 'Relay absent from DSH boot graph'
        for agent, text in [('codex','first'),('codex','@反重力：复核'),('codex','continuation')]:
            data = json.dumps({'session':'integration-test','agent':agent,'text':text}).encode()
            req = Request(origin+'/api/relay-dual-agent/turn',data=data,headers={
                'Content-Type':'application/json','Origin':origin,'Sec-Fetch-Site':'same-origin'
            })
            try:
                with opener.open(req, timeout=12) as response:
                    result=json.load(response)
            except HTTPError as error:
                print('Relay host returned',error.code,error.read().decode()[:120])
                raise SystemExit(1)
            print('Relay host',result['agent'],result['reply'][:15],result['handedOff'])
        assert result['reply'].startswith('codex:2:')
        print('PASS: actual DSH Web Host, authenticated route, two mock CLI sessions')
        break
    time.sleep(.6)
else:
    safe=re.sub(r'\?token=[A-Za-z0-9_-]+','?[redacted]',log.read_text(errors='replace'))
    raise SystemExit(safe[-1400:] or 'No startup signal')

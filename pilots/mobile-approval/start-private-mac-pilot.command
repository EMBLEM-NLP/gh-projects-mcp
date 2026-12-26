#!/bin/bash
# Run by the owner from a local Terminal; no production bridge or key.
set -euo pipefail
cd "$(dirname "$0")"
TS="/Applications/Tailscale.app/Contents/MacOS/Tailscale"
NODE="/Applications/ChatGPT.app/Contents/Resources/node"
PORT=8768; HTTPS_PORT=8443
# Optional offline QR helper. Compile only from this reviewed source; no network dependency.
if [[ ! -x ./qr-enrollment && -x /usr/bin/swiftc ]]; then
 /usr/bin/swiftc -O qr-enrollment.swift -o qr-enrollment || echo "QR helper unavailable; manual enrollment remains available." >&2
fi
[[ -x "$TS" && -x "$NODE" && -d node_modules ]] || { echo "Pilot prerequisites missing; do not start." >&2; exit 1; }
if /usr/sbin/lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "Local pilot port in use; no changes made." >&2; exit 1; fi
STATUS="$("$TS" status --json)"
DNS="$(printf '%s' "$STATUS" | python3 -c 'import sys,json;d=json.load(sys.stdin);assert d["BackendState"]=="Running" and d["Self"]["Online"];print(d["Self"]["DNSName"].rstrip("."))')"
LOGIN="$(printf '%s' "$STATUS" | python3 -c 'import sys,json;d=json.load(sys.stdin);u=d["User"][str(d["Self"]["UserID"])]["LoginName"];assert u;print(u)')"
unset STATUS
[[ "$DNS" == *.ts.net && -n "$LOGIN" ]] || { echo "Could not validate private Tailscale identity." >&2; exit 1; }
# Do not overwrite any other Serve or Funnel route.
"$TS" serve status --json | python3 -c 'import sys,json;d=json.load(sys.stdin);assert "8443" not in (d.get("TCP") or {});assert not any(k.endswith(":8443") for k in (d.get("Web") or {}));assert not any((d.get("AllowFunnel") or {}).values())' || { echo "Existing route or public Funnel detected. No changes made." >&2; exit 1; }
"$TS" serve --bg --https="$HTTPS_PORT" "http://127.0.0.1:$PORT"
# Inspect the exact new private port mapping before starting any application.
verify_route() {
 "$TS" serve status --json | python3 -c 'import sys,json;d=json.load(sys.stdin);w=[v for k,v in (d.get("Web") or {}).items() if k.endswith(":8443")];assert len(w)==1;assert set(w[0]["Handlers"])=={"/"};assert w[0]["Handlers"]["/"]["Proxy"].rstrip("/")=="http://127.0.0.1:8768";assert not any((d.get("AllowFunnel") or {}).values())' >/dev/null 2>&1
}
cleanup() { if verify_route; then "$TS" serve --https="$HTTPS_PORT" off || true; else echo "Pilot route changed; leave it alone and inspect manually." >&2; fi; }
trap cleanup EXIT
verify_route || { echo "Could not prove private pilot route; stopping." >&2; exit 1; }
echo "Private test URL: https://$DNS:$HTTPS_PORT/"
echo "This pilot only edits fake data. Leave this window open. Never share its enrollment code."
/usr/bin/env -i PATH=/usr/bin:/bin HOME="$HOME" PILOT_ORIGIN="https://$DNS:$HTTPS_PORT" PILOT_TAILSCALE_LOGIN="$LOGIN" PILOT_LOCAL_PORT="$PORT" "$NODE" pilot-host.mjs

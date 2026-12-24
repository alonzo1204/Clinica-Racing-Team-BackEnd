#!/usr/bin/env bash
# CI only: starts the image as the three Railway services against a throwaway
# local PostgreSQL, then checks health and graceful shutdown.
set -euo pipefail
image="$1"
test "${CI:-}" = "true"

# Job logs need authentication; surface a failure as a public annotation.
# Everything here is synthetic and no secret is printed.
exec > >(tee /tmp/smoke.log) 2>&1
report() {
  status=$?
  for n in api scheduler worker; do
    docker inspect "$n" > /dev/null 2>&1 || continue
    echo "== $n"
    docker logs "$n" 2>&1 | tail -8
  done
  [ "$status" = 0 ] && return
  sleep 1
  echo "::error title=image smoke::$(tail -c 3000 /tmp/smoke.log | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')"
}
trap report EXIT

node -e '
const sharp = require("sharp");
const lines = ["Transferencia exitosa","S/ 20.50","24 de dic 2026","Número de operación 12345678"];
const text = lines.map((t, i) => `<text x="40" y="${90 + i * 100}" font-family="DejaVu Sans" font-size="48">${t}</text>`).join("");
sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="500"><rect width="100%" height="100%" fill="white"/>${text}</svg>`)).png().pipe(process.stdout);
' > /tmp/receipt.png

docker run --rm "$image" tesseract --version
docker run --rm "$image" tesseract --list-langs | grep -qx spa
docker run --rm -i -v "$PWD/scripts/smoke-ocr.mjs:/app/smoke-ocr.mjs:ro" "$image" node smoke-ocr.mjs < /tmp/receipt.png

{
  grep -E '^[A-Z_]+=' .env.example |
    grep -vE '^(NODE_ENV|HOST|DB_[A-Z_]+|JWT_SECRET|OTP_SECRET|CORS_ORIGINS|OCR_TESSERACT_PATH)='
  echo "DATABASE_URL=postgresql://crt_smoke:ephemeral-ci-only@127.0.0.1:55432/crt_smoke"
  echo "DB_SSL=false"
  echo "CORS_ORIGINS=https://example.test"
  echo "JWT_SECRET=$(openssl rand -hex 32)"
  echo "OTP_SECRET=$(openssl rand -hex 32)"
  echo "OCR_TESSERACT_PATH=/usr/bin/tesseract"
} > /tmp/smoke.env
run() { docker run --network host --env-file /tmp/smoke.env "$@"; }

run --rm "$image" npm run start:migrate
# Node is PID 1 on purpose: behind "npm start", SIGTERM never reaches the
# graceful shutdown handler.
run -d --name api "$image" node dist/server.js
run -d --name scheduler "$image" node dist/modules/automation/cli.js scheduler
run -d --name worker "$image" node dist/modules/automation/cli.js worker

for path in live ready automation; do
  curl --silent --fail --retry 30 --retry-delay 1 --retry-all-errors \
    "http://127.0.0.1:3000/api/v1/health/$path"
  echo
done
memory=$(docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' api scheduler worker)
echo "$memory"

for name in api scheduler worker; do
  docker stop --time 20 "$name" > /dev/null
  docker logs "$name" 2>&1 | grep -q "shutdown complete"
  test "$(docker inspect -f '{{.State.ExitCode}}' "$name")" != "137"
done
echo "::notice title=image smoke::$(grep '^OCR ok' /tmp/smoke.log) | $(echo "$memory" | tr '\n' ' ')"

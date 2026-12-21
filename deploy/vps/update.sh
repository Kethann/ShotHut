#!/bin/sh
# Keeps the VPS on the newest main that passed GitHub CI. Nobody deploys to the server: it updates itself.
# Run every 5 minutes by shothut-update.timer (see README.md). Safe to run by hand: sh deploy/vps/update.sh
#
#   1. fetch main from GitHub (public repo, no token);
#   2. skip unless the CI workflow succeeded for that exact commit;
#   3. build the new images at low priority while the old containers keep running;
#   4. run waiting database migrations; if any fails, nothing is restarted;
#   5. swap the containers (a few seconds) and record the commit.
# A commit whose build or migration fails is remembered and not retried; the next commit is tried as usual.
set -eu

APP_DIR=/opt/shothut
REPO=Kethann/ShotHut
COMPOSE="docker compose -f docker-compose.yml -f deploy/vps/docker-compose.vps.yml"

cd "$APP_DIR"
exec 9>/run/shothut-update.lock
flock -n 9 || exit 0

git fetch -q origin main
NEW=$(git rev-parse FETCH_HEAD)
[ "$NEW" = "$(cat .deployed 2>/dev/null || true)" ] && exit 0
[ "$NEW" = "$(cat .failed 2>/dev/null || true)" ] && exit 0

runs=$(curl -fsS "https://api.github.com/repos/$REPO/actions/workflows/ci.yml/runs?head_sha=$NEW&status=success&per_page=1" | grep -o '"total_count": *[0-9]*' | grep -o '[0-9]*$' || echo 0)
[ "${runs:-0}" -gt 0 ] || exit 0

echo "Updating to $NEW"
fail() { echo "$NEW" > .failed; echo "Update to $NEW failed at: $1. Still running $(cat .deployed 2>/dev/null || echo the previous version)."; exit 1; }

git reset -q --hard "$NEW"
export APP_VERSION="$NEW"
# Build only web and ftp: a full build races on the shared image tag. Low priority keeps camera sync responsive.
nice -n 19 ionice -c3 $COMPOSE build web ftp || fail build
$COMPOSE run --rm --no-deps web node scripts/migrate.mjs --apply || fail migrations
$COMPOSE up -d --no-build --remove-orphans || fail restart

echo "$NEW" > .deployed
rm -f .failed
docker image prune -f > /dev/null
echo "Now on $NEW"

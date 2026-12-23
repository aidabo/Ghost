#!/bin/bash
#
# deploy-on-ec2.sh — backend (ghost) deploy on the EC2 host.
#
#   Version : env VERSION > 1st arg > SSM parameter > workdir/.env (running tag)
#             > deploy.version (stale by design; last resort)
#   Tenant  : TENANT=<tenant>; used for the SSM parameter default and logs, and
#             given to compose as ${TENANT} (the mails' logo is <front>/brand/<TENANT>/…;
#             the compose file's ghost service needs `- TENANT=${TENANT}`).
#             The image is shared by tenants.
#   Image   : s3://60-legacy/deploy-image/ghost-<VERSION>.tar.gz
#   Compose : exports GHOST_IMAGE_TAG; restarts only the `ghost` service.
#   Log     : /var/log/ghost-deploy/backend-<timestamp>.log
#
# This script is installed on the target by scripts/deploy-backend.mjs.
set -o pipefail

S3_BUCKET="${S3_BUCKET:-60-legacy}"
S3_FOLDER="${S3_FOLDER:-deploy-image}"
AWS_REGION="${AWS_REGION:-ap-northeast-1}"
IMAGE_NAME="ghost"
SERVICE_NAME="${SERVICE_NAME:-ghost}"
TENANT="${TENANT:-60-think}"
case "$TENANT" in
  ""|*[!a-z0-9-]*)
    echo "[ERROR] invalid tenant: $TENANT (lowercase letters, digits, hyphens)" >&2
    exit 1
    ;;
esac
ARTIFACT_NAME="${ARTIFACT_NAME:-$IMAGE_NAME}"
SSM_PARAM="${SSM_PARAM:-/$TENANT/prd/deploy/backend/version}"
# 実体の場所を基準にする。この script は compose の作業ディレクトリに置き、
# /usr/local/sbin/deploy-backend-on-ec2.sh から symlink で呼べるようにする。
# symlink 経由でも `docker compose` が compose ファイルを見つけられるよう cd する。
SELF="$0"
if command -v readlink >/dev/null 2>&1; then
  SELF="$(readlink -f "$0" 2>/dev/null || printf '%s' "$0")"
fi
DIR="$(cd "$(dirname "$SELF")" && pwd)"
cd "$DIR"

# --- version resolution -------------------------------------------------------
# どの出どころの値かは失敗時に効くので、最後まで持ち回る。
VERSION_SOURCE="${VERSION:+environment}"
if [ -z "${VERSION:-}" ] && [ -n "${1:-}" ]; then
  VERSION="$1"
  VERSION_SOURCE="argument"
fi
if [ -z "${VERSION:-}" ] && [ -n "$SSM_PARAM" ] && command -v aws >/dev/null 2>&1; then
  VERSION="$(aws ssm get-parameter --region "$AWS_REGION" --name "$SSM_PARAM" \
    --query Parameter.Value --output text 2>/dev/null || true)"
  if [ -n "${VERSION:-}" ]; then
    VERSION_SOURCE="SSM $SSM_PARAM"
    echo "[INFO] VERSION from SSM $SSM_PARAM: $VERSION"
  fi
fi
if [ -z "${VERSION:-}" ] && [ -f "$DIR/.env" ]; then
  # 手動実行の既定は「いま動いている tag」。deploy.version はビルド時の控えで
  # 古いことがあるため、配備のたびにこの script が書く .env を先に見る。
  # .env の行は `export KEY=VALUE`（source できる形）。export の有無どちらも読む。
  VERSION="$(grep -E '^(export[[:space:]]+)?GHOST_IMAGE_TAG=' "$DIR/.env" | head -n1 | sed -E 's/^(export[[:space:]]+)?[^=]*=//' || true)"
  if [ -n "${VERSION:-}" ]; then
    VERSION_SOURCE="$DIR/.env"
    echo "[INFO] VERSION from $DIR/.env: $VERSION"
  fi
fi
if [ -z "${VERSION:-}" ]; then
  for vf in "$DIR/deploy.version" "$PWD/deploy.version"; do
    [ -f "$vf" ] || continue
    VERSION="$(grep -vE '^[[:space:]]*(#|$)' "$vf" | head -n1)"
    VERSION="${VERSION#VERSION=}"
    VERSION="${VERSION#\"}"; VERSION="${VERSION%\"}"
    VERSION="${VERSION#\'}"; VERSION="${VERSION%\'}"
    if [ -n "$VERSION" ]; then
      VERSION_SOURCE="$vf"
      echo "[WARN] VERSION from $vf (build-time note; can be stale): $VERSION" >&2
      break
    fi
  done
fi
if [ -z "${VERSION:-}" ]; then
  echo "[ERROR] VERSION not set. Pass it: ./deploy-on-ec2.sh <VERSION>" >&2
  echo "        (or set $SSM_PARAM / run once so workdir/.env has the tag / place deploy.version next to this script)" >&2
  exit 1
fi
# The tag goes into an S3 key and a Docker tag; refuse anything outside a
# conservative tag alphabet.
case "$VERSION" in
  ""|*[!A-Za-z0-9._-]*|[.-]*|*[.-])
    echo "[ERROR] invalid VERSION: $VERSION (from ${VERSION_SOURCE:-unknown})" >&2
    exit 1
    ;;
esac

# --- logging -----------------------------------------------------------------
LOG_DIR="${LOG_DIR:-/var/log/ghost-deploy}"
# 配備は root（SSM）でも ubuntu でも走る。root が作った 0755 の dir は ubuntu から
# 書けないので、書けるかどうかまで見る（tee が失敗すると以降のログが消える）。
if ! { mkdir -p "$LOG_DIR" 2>/dev/null && [ -w "$LOG_DIR" ]; }; then
  LOG_DIR="$DIR/logs"
  mkdir -p "$LOG_DIR"
fi
LOG="$LOG_DIR/backend-$(date +%Y%m%dT%H%M%S%z).log"
exec > >(tee -a "$LOG") 2>&1
echo "[INFO] deploy start tenant=$TENANT version=$VERSION (from ${VERSION_SOURCE:-unknown}) dir=$DIR log=$LOG"

# --- backend compose env ------------------------------------------------------
# The backend compose file interpolates ${GHOST_MYSQL_*} / ${GHOST_S3_*} /
# ${GHOST_HOST_PORT} and has no .env file. Do NOT source the file: it lives in
# the deploy user's workdir and this script runs as root. Parse key=value lines
# into a root-only file and let compose read it.
COMPOSE=(docker compose)
ENV_FILE="${DEPLOY_ENV_FILE:-}"
if [ -z "$ENV_FILE" ]; then
  for candidate in "$DIR/env.prd.sh" "$DIR/env-prd.sh" "$PWD/env.prd.sh" "$PWD/env-prd.sh"; do
    if [ -f "$candidate" ]; then ENV_FILE="$candidate"; break; fi
  done
fi
if [ -n "$ENV_FILE" ] && [ ! -f "$ENV_FILE" ]; then
  echo "[FATAL] DEPLOY_ENV_FILE not found: $ENV_FILE" >&2
  exit 1
fi
if [ -z "$ENV_FILE" ] && [ "${ALLOW_NO_ENV_FILE:-0}" != "1" ]; then
  echo "[FATAL] no compose env file (env.prd.sh / env-prd.sh in $DIR or $PWD). Set DEPLOY_ENV_FILE, or ALLOW_NO_ENV_FILE=1 if the compose file needs none" >&2
  exit 1
fi
if [ -n "$ENV_FILE" ]; then
  SAFE_ENV="$(mktemp)"
  chmod 600 "$SAFE_ENV"
  grep -vE '^[[:space:]]*(export[[:space:]]+)?(GHOST_IMAGE_TAG|TENANT)=' "$ENV_FILE" \
    | grep -E '^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=' \
    | sed -E 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=[[:space:]]*/\2=/' \
    > "$SAFE_ENV" || true
  echo "GHOST_IMAGE_TAG=$VERSION" >> "$SAFE_ENV"
  # テナント名（メールのロゴ <front>/brand/<TENANT>/…）は、この配布のテナント（SSM で渡す TENANT）だけを正にする。
  # 下で export するので compose の ${TENANT} はシェルの値になり、env-prd.sh に書いた TENANT は使われない。
  # 混乱しないよう、env-prd.sh の TENANT 行は上の grep で外し（GHOST_IMAGE_TAG と同じ）、配布のテナントを 1 行だけ書く
  echo "TENANT=$TENANT" >> "$SAFE_ENV"
  COMPOSE=(docker compose --env-file "$SAFE_ENV")
  trap 'rm -f "$SAFE_ENV"' EXIT
  echo "[INFO] using compose env file: $ENV_FILE (sanitized)"
fi

export GHOST_IMAGE_TAG="$VERSION"
export TENANT

# 手で `docker compose down/up` を叩くときにも同じイメージタグが要る。
# 配備は --env-file で一時ファイル（秘密を含む）を渡しているため、SSM で入った
# 素のシェルには GHOST_IMAGE_TAG が無く、`${GHOST_IMAGE_TAG:?...}` で落ちる。
# compose と同じディレクトリに「タグだけ」の .env を置き、手動操作でも同じタグを
# 引けるようにする（秘密は書かない）。
#
# **検証が通ってから**書く。途中で失敗したときに .env だけ新 tag になると、手動の
# `docker compose` が存在しない／未稼働の tag を指してしまう。symlink はたどらず、
# 同一 dir の temp から mv で置き換える。
write_tag_env() {
  if [ -L "$DIR/.env" ]; then
    echo "[FATAL] $DIR/.env is a symlink; refusing to write" >&2
    return 1
  fi
  # 固定名だと、deploy user が先に symlink を置いて root に任意ファイルを書かせられる。
  # mktemp は O_EXCL で作るので、置かれた symlink をたどらない。
  TMP="$(mktemp "$DIR/.env.tmp.XXXXXX")" || {
    echo "[FATAL] cannot create a temp file in $DIR" >&2
    return 1
  }
  # source しても効くよう export を付ける（compose の .env も export を受ける）。
  # TENANT も書く（手動の compose でもメールのロゴのテナントが同じになるように。秘密ではない）
  if ! printf 'export GHOST_IMAGE_TAG=%s\nexport TENANT=%s\n' "$VERSION" "$TENANT" > "$TMP"; then
    rm -f "$TMP"
    echo "[FATAL] cannot write $DIR/.env (owner: $(ls -ld "$DIR" | awk '{print $3}'))" >&2
    return 1
  fi
  chmod 0644 "$TMP"
  # root（SSM）で配備したあとでも ubuntu の手動実行が .env を書けるようにする。
  chown "${DEPLOY_USER:-ubuntu}:${DEPLOY_USER:-ubuntu}" "$TMP" 2>/dev/null || true
  # この script は set -e ではないので、mv の失敗を自分で拾って後片付けする。
  # rename は directory entry を置き換えるので、置かれた symlink をたどらない。
  if ! mv -fT "$TMP" "$DIR/.env"; then
    rm -f "$TMP"
    echo "[FATAL] cannot replace $DIR/.env (owner: $(ls -ld "$DIR" | awk '{print $3}'))" >&2
    return 1
  fi
  echo "[INFO] wrote $DIR/.env (GHOST_IMAGE_TAG=$VERSION) for manual docker compose"
}

# --- old images and disk space (before download and before any stop) ---------
# 2026-12-23: 60-think の worker で、古い版の image が root にたまって一杯になり、image を広げる途中で
# 止まった（containerd の image store では compose up で広げるので、古い container を消した後に止まる）。
# backend も同じ作りなので、container に触る前に
#   1. 使っていない古い版の ghost image を消す（今の版・container が使う版は残し、足りなければ前の版を残す）
#   2. 落として広げるのに要る空きが無ければ、何も止めずに中止する
# （01-ghost-front の apps/host/deploy-on-ec2.sh と同じ決め）
KEEP_PREVIOUS_IMAGES="${KEEP_PREVIOUS_IMAGES:-1}"
MIN_FREE_MB="${MIN_FREE_MB:-1024}"
IMAGE_SPACE_FACTOR="${IMAGE_SPACE_FACTOR:-4}"

prune_old_images() {
  local image="$1" in_use tag ref kept
  # docker ps が失敗したら、使用中の版を知らないまま消すことになるので止める
  if ! in_use="$(docker ps -a --format '{{.Image}}' 2>/dev/null | sort -u)"; then
    echo "[FATAL] cannot list containers (docker ps failed). Nothing was stopped." >&2
    exit 1
  fi
  kept="$(printf '%s\n' "$in_use" | grep -c "^$image:" || true)"
  kept="$((kept - $(printf '%s\n' "$in_use" | grep -Fxc -- "$image:$VERSION" || true)))"
  while IFS= read -r tag; do
    [ -n "$tag" ] && [ "$tag" != "<none>" ] || continue
    ref="$image:$tag"
    [ "$tag" = "$VERSION" ] && continue
    if printf '%s\n' "$in_use" | grep -Fxq -- "$ref"; then
      echo "[INFO] keep image in use: $ref"
      continue
    fi
    if [ "$kept" -lt "$KEEP_PREVIOUS_IMAGES" ]; then
      kept=$((kept + 1))
      echo "[INFO] keep previous image for rollback: $ref"
      continue
    fi
    if docker rmi "$ref" >/dev/null 2>&1; then
      echo "[INFO] removed old image: $ref"
    else
      echo "[WARN] could not remove old image: $ref"
    fi
  done < <(docker images "$image" --format '{{.CreatedAt}}\t{{.Tag}}' 2>/dev/null | sort -r | cut -f2)
  docker image prune -f >/dev/null 2>&1 || true
}

free_mb() { { df -Pm "$1" 2>/dev/null || true; } | awk 'NR==2 && $4 ~ /^[0-9]+$/ {print $4}'; }

s3_size_mb() {  # 無ければ何も出さない
  local bytes
  bytes="$(aws s3api head-object --bucket "$S3_BUCKET" --key "$S3_FOLDER/$1" \
    --region "$AWS_REGION" --query 'ContentLength' --output text 2>/dev/null || true)"
  case "$bytes" in
    ''|None|*[!0-9]*) return 0 ;;
    *) echo $(( (bytes + 1048575) / 1048576 )) ;;
  esac
}

# 要る空きの見積もり（実測ではなく、安全側の目安）:
#   docker の置き場: 落とす archive の大きさ × IMAGE_SPACE_FACTOR + MIN_FREE_MB
#     .tar.gz は load で tar に戻し、さらに layer を広げる（containerd では content と snapshot の 2 か所）ので
#     gz の 3〜4 倍になる。足りずに止まったら IMAGE_SPACE_FACTOR / MIN_FREE_MB を env で変えて配り直す
#   .tar しか無い古い置き方は、もう展開済みの大きさなので × 2（content と snapshot）で見る
#   作業ディレクトリ: archive そのもの + MIN_FREE_MB（落とすときだけ）
check_disk_space() {
  local dl_mb=0 factor="$IMAGE_SPACE_FACTOR" need data_dir free free_work f size
  if [ "${SKIP_PULL_IF_PRESENT:-0}" = "1" ] && docker image inspect "$IMAGE_NAME:$VERSION" >/dev/null 2>&1; then
    dl_mb=0
  else
    size="$(s3_size_mb "$ARTIFACT_NAME-$VERSION.tar.gz")"
    if [ -z "$size" ]; then
      size="$(s3_size_mb "$ARTIFACT_NAME-$VERSION.tar")"
      factor=2
    fi
    if [ -z "$size" ]; then
      echo "[FATAL] cannot read the size of s3://$S3_BUCKET/$S3_FOLDER/$ARTIFACT_NAME-$VERSION.tar.gz (or .tar). Nothing was stopped." >&2
      exit 1
    fi
    dl_mb="$size"
  fi
  need=$((dl_mb * factor + MIN_FREE_MB))
  data_dir="$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || true)"
  data_dir="${data_dir:-/var/lib/docker}"
  free="$(free_mb "$data_dir")"
  if [ -d /var/lib/containerd ]; then
    f="$(free_mb /var/lib/containerd)"
    if [ -z "$f" ]; then
      free=""
      data_dir=/var/lib/containerd
    elif [ -n "$free" ] && [ "$f" -lt "$free" ]; then
      free="$f"
      data_dir=/var/lib/containerd
    fi
  fi
  if [ -z "$free" ]; then
    echo "[FATAL] cannot read free disk space at $data_dir (df failed). Nothing was stopped." >&2
    exit 1
  fi
  echo "[INFO] disk: free ${free} MB at $data_dir; need ~${need} MB (archive ${dl_mb} MB x ${factor} + ${MIN_FREE_MB})"
  if [ "$free" -lt "$need" ]; then
    echo "[FATAL] not enough disk space at $data_dir: free ${free} MB < need ${need} MB. Nothing was stopped." >&2
    echo "[FATAL] remove unused images (docker images) or grow the disk, then deploy again." >&2
    exit 1
  fi
  [ "$dl_mb" -gt 0 ] || return 0
  free_work="$(free_mb .)"
  if [ -z "$free_work" ]; then
    echo "[FATAL] cannot read free disk space at $(pwd) (df failed). Nothing was stopped." >&2
    exit 1
  fi
  if [ "$free_work" -lt $((dl_mb + MIN_FREE_MB)) ]; then
    echo "[FATAL] not enough disk space at $(pwd) to download: free ${free_work} MB < need $((dl_mb + MIN_FREE_MB)) MB. Nothing was stopped." >&2
    exit 1
  fi
}

prune_old_images "$IMAGE_NAME"
check_disk_space

# --- download the image --------------------------------------------------------
# Always load from S3 by default: a tag can be rebuilt and re-uploaded with
# VERSION=..., and a stale local image with the same tag would pass the tag check.
if [ "${SKIP_PULL_IF_PRESENT:-0}" = "1" ] && docker image inspect "$IMAGE_NAME:$VERSION" >/dev/null 2>&1; then
  echo "[INFO] image already present: $IMAGE_NAME:$VERSION (skip download because SKIP_PULL_IF_PRESENT=1)"
else
  GZ="$ARTIFACT_NAME-$VERSION.tar.gz"
  TAR="$ARTIFACT_NAME-$VERSION.tar"
  ARCHIVE=""
  if aws s3 cp "s3://$S3_BUCKET/$S3_FOLDER/$GZ" "$GZ" --region "$AWS_REGION"; then
    ARCHIVE="$GZ"
  else
    echo "[INFO] $GZ not found in S3 — falling back to $TAR"
    if ! aws s3 cp "s3://$S3_BUCKET/$S3_FOLDER/$TAR" "$TAR" --region "$AWS_REGION"; then
      echo "[FATAL] image archive not found in S3: $GZ / $TAR (nothing restarted)" >&2
      exit 1
    fi
    ARCHIVE="$TAR"
  fi
  # A failed load must stop here: a stale local image with the same tag would
  # otherwise be restarted and pass the tag check.
  if ! docker load -i "$ARCHIVE"; then
    rm -f "$ARCHIVE"
    echo "[FATAL] docker load failed: $ARCHIVE (nothing restarted)" >&2
    exit 1
  fi
  rm -f "$ARCHIVE"
fi

# --- restart only the ghost service -------------------------------------------
"${COMPOSE[@]}" stop "$SERVICE_NAME" || true
"${COMPOSE[@]}" rm -f "$SERVICE_NAME" || true
"${COMPOSE[@]}" up -d "$SERVICE_NAME"

# --- verify the running image tag ---------------------------------------------
echo "=== verify image tag ==="
CID="$("${COMPOSE[@]}" ps -q "$SERVICE_NAME" 2>/dev/null || true)"
if [ -z "$CID" ]; then
  echo "[FATAL] no running container for service: $SERVICE_NAME" >&2
  exit 1
fi
IMG="$(docker inspect -f '{{.Config.Image}}' "$CID" 2>/dev/null || true)"
echo "[INFO] $SERVICE_NAME -> ${IMG:-<unknown>}"
case "$IMG" in
  "$IMAGE_NAME:$VERSION") ;;
  *) echo "[FATAL] $SERVICE_NAME is not running $IMAGE_NAME:$VERSION" >&2; exit 1 ;;
esac

# メールのロゴのテナント。compose の ghost に `- TENANT=${TENANT}` が無いと届かない（配布は止めない。ロゴが共通の画像になるだけ）
RUNNING_TENANT="$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$CID" 2>/dev/null | sed -n 's/^TENANT=//p' | head -n1)"
if [ -z "$RUNNING_TENANT" ]; then
  echo "[WARN] $SERVICE_NAME has no TENANT: add \`- TENANT=\${TENANT}\` to the ghost service's environment in $DIR's compose file (mail logo falls back to the common image)" >&2
elif [ "$RUNNING_TENANT" != "$TENANT" ]; then
  echo "[WARN] $SERVICE_NAME has TENANT=$RUNNING_TENANT, not this deploy's $TENANT: the compose file (or its env_file) sets another value; make it \`- TENANT=\${TENANT}\` in the ghost service's environment (mails show $RUNNING_TENANT's logo)" >&2
else
  echo "[INFO] $SERVICE_NAME has TENANT=$RUNNING_TENANT"
fi

# 検証が通ったので、手動 compose 用の tag を確定する。
write_tag_env || exit 1

# --- mandatory post-deploy log ------------------------------------------------
echo "=== docker compose ps ==="
"${COMPOSE[@]}" ps "$SERVICE_NAME" || true
sleep 3
echo "=== recent container logs (tail 100) ==="
"${COMPOSE[@]}" logs --tail=100 --no-color "$SERVICE_NAME" || true

docker images | grep "<none>" | awk '{print $3}' | xargs -r docker rmi --force || true

echo "[OK] deploy complete version=$VERSION log=$LOG"

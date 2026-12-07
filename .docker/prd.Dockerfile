# syntax=docker.io/docker/dockerfile:1
FROM ghost:5.116.2-alpine

# Set timezone
ENV TZ=Asia/Tokyo
RUN apk add --no-cache tzdata && \
    cp /usr/share/zoneinfo/$TZ /etc/localtime && \
    echo $TZ > /etc/timezone

ENV GHOST_INSTALL=/var/lib/ghost
ENV GHOST_CONTENT=/var/lib/ghost/content
ENV GHOST_VERSION=5.116.2 

# Custom package name of lexical editor
ENV KG_NODES=@tryghost/kg-default-nodes
ENV KG_HTML_RENDERER=@tryghost/kg-lexical-html-renderer
ENV ADMIN_API_SCHEMA=@tryghost/admin-api-schema

# Copy local package
COPY --chown=node:node ghost/core/.yalc ${GHOST_INSTALL}/current/.yalc

# Modify package.json to use local .yalc packages
RUN set -eux; \
    cd ${GHOST_INSTALL}/current && \
    gosu node sed -i -e '/"@tryghost\/url-utils": "4.4.8",/a "@tryghost/user-events": "file:.yalc/@tryghost/user-events",' package.json && \
    gosu node sed -i 's/"@tryghost\/kg-default-nodes": "1\.4\.5"/"@tryghost\/kg-default-nodes": "file:.yalc\/@tryghost\/kg-default-nodes"/' package.json && \
    gosu node sed -i 's/"@tryghost\/kg-lexical-html-renderer": "1\.3\.5"/"@tryghost\/kg-lexical-html-renderer": "file:.yalc\/@tryghost\/kg-lexical-html-renderer"/' package.json && \
    gosu node sed -i 's/"@tryghost\/admin-api-schema": *"4\.5\.5"/"@tryghost\/admin-api-schema": "file:.yalc\/@tryghost\/admin-api-schema"/' package.json;

# use `git log --author="name@aaaa.com" --pretty=format:"" --name-status | sort -u` to get the list of customed files changed by author
# Set permissions
RUN chown -R node:node ${GHOST_CONTENT}

# Simplified COPY section (grouped by directory)
COPY --chown=node:node .docker/components/tryghost-api-framework-5.116.2.tgz ${GHOST_INSTALL}/current/core/components
COPY --chown=node:node ghost/core/core/server/data/schema/schema.js ${GHOST_INSTALL}/current/core/server/data/schema
# Fresh-install seeds: knex-migrator's init() builds the permissions table from
# fixtures.json and first-boot populateDefaults() seeds settings from
# default-settings.json. Neither runs the versioned migrations, so these two
# files must ship in the image; only /data/ghost/content is a volume.
COPY --chown=node:node ghost/core/core/server/data/schema/fixtures/fixtures.json ${GHOST_INSTALL}/current/core/server/data/schema/fixtures
COPY --chown=node:node ghost/core/core/server/data/schema/default-settings/default-settings.json ${GHOST_INSTALL}/current/core/server/data/schema/default-settings
COPY --chown=node:node ghost/core/core/server/api/endpoints ${GHOST_INSTALL}/current/core/server/api/endpoints
COPY --chown=node:node ghost/core/core/server/data/migrations/versions/5.115 ${GHOST_INSTALL}/current/core/server/data/migrations/versions/5.115
COPY --chown=node:node ghost/core/core/server/data/migrations/versions/5.116 ${GHOST_INSTALL}/current/core/server/data/migrations/versions/5.116
# knex-migrator's init() runs migrations/init/* only and then records versions/**
# as done without running them, so a fresh database gets nothing that lives only
# in a versioned migration. hooks/init/after.js adds the FULLTEXT(ngram) indexes
# that schema.js cannot express. The base image ships upstream's hooks/init/,
# which has no `after`, so index.js must be overridden along with it.
COPY --chown=node:node ghost/core/core/server/data/migrations/hooks/init/after.js ${GHOST_INSTALL}/current/core/server/data/migrations/hooks/init
COPY --chown=node:node ghost/core/core/server/data/migrations/hooks/init/index.js ${GHOST_INSTALL}/current/core/server/data/migrations/hooks/init
COPY --chown=node:node ghost/core/core/server/models ${GHOST_INSTALL}/current/core/server/models
COPY --chown=node:node ghost/core/core/server/services/mail ${GHOST_INSTALL}/current/core/server/services/mail
# スタッフのパスワードの 6 桁のコード（services/auth/password-reset-code.js）
COPY --chown=node:node ghost/core/core/server/services/auth ${GHOST_INSTALL}/current/core/server/services/auth
# 「アカウント作成」の招待の 6 桁の認証コード（Invites.add に 6 桁を入れる。services/auth/invitation-code.js と組）
COPY --chown=node:node ghost/core/core/server/services/invites ${GHOST_INSTALL}/current/core/server/services/invites
# 会員の 6 桁のコード（services/members の SingleUseTokenProvider・api・members-ssr・middleware）
COPY --chown=node:node ghost/core/core/server/services/members ${GHOST_INSTALL}/current/core/server/services/members
# メールのロゴを front のロゴに（services/lib/front-logo.js。無ければ今までの Ghost のロゴ）。使うところ:
# 雛形を組む EmailContentGenerator（mail・api-version-compatibility の雛形）、取り込みの終わりのメール 2 つ、
# スタッフの節目のメール（services/staff）。2FA のメールは services/auth/session（上の services/auth に入る）
COPY --chown=node:node ghost/core/core/server/services/lib/front-logo.js ${GHOST_INSTALL}/current/core/server/services/lib/
COPY --chown=node:node ghost/core/core/server/services/lib/EmailContentGenerator.js ${GHOST_INSTALL}/current/core/server/services/lib/
# メールを画面の言葉（ja・en・zh）で作る t（services/lib/mail-i18n.js）。招待の文は services/invites/invite-mail-copy.js（invites は丸ごと COPY 済み）
COPY --chown=node:node ghost/core/core/server/services/lib/mail-i18n.js ${GHOST_INSTALL}/current/core/server/services/lib/
# api-version-compatibility の雛形（元のイメージには templates が無い）
COPY --chown=node:node ghost/core/core/server/services/api-version-compatibility/templates ${GHOST_INSTALL}/current/core/server/services/api-version-compatibility/templates
COPY --chown=node:node ghost/core/core/server/data/importer/email-template.js ${GHOST_INSTALL}/current/core/server/data/importer/
# 取り込み完了のメールの呼ぶ側（t: mailT() を渡す。docs/mail-user-locale.md）
COPY --chown=node:node ghost/core/core/server/data/importer/import-manager.js ${GHOST_INSTALL}/current/core/server/data/importer/
# スタッフ通知のメール（件名・本文・3 言語）。雛形は全て（文言・t を変えた）
COPY --chown=node:node ghost/core/core/server/services/staff/StaffServiceEmails.js ${GHOST_INSTALL}/current/core/server/services/staff/
COPY --chown=node:node ghost/core/core/server/services/staff/email-templates ${GHOST_INSTALL}/current/core/server/services/staff/email-templates
# コメント通知のメール（3 言語・受信者の言葉）。雛形は全て
COPY --chown=node:node ghost/core/core/server/services/comments/CommentsServiceEmails.js ${GHOST_INSTALL}/current/core/server/services/comments/
COPY --chown=node:node ghost/core/core/server/services/comments/email-templates ${GHOST_INSTALL}/current/core/server/services/comments/email-templates
# どちらも回数の制限は brute.js と spam-prevention.js（codeAttempts）
COPY --chown=node:node ghost/core/core/server/web/shared/middleware/brute.js ${GHOST_INSTALL}/current/core/server/web/shared/middleware
# 家族・グループの招待（招待の group_id・登録したらそのグループへ・token で 1 件読む。jibunsee-react docs/planning/invite-links.md）
COPY --chown=node:node ghost/core/core/server/services/invitations ${GHOST_INSTALL}/current/core/server/services/invitations
# Users.js: hands tenant-wide background music (owner_scope 'bgm') to the site owner before a user is deleted
# (front docs/planning/explainer-bgm-assets-plan.md §4).
COPY --chown=node:node ghost/core/core/server/services/Users.js ${GHOST_INSTALL}/current/core/server/services/
COPY --chown=node:node ghost/core/core/server/web/shared/middleware/api/spam-prevention.js ${GHOST_INSTALL}/current/core/server/web/shared/middleware/api
COPY --chown=node:node ghost/core/core/server/services/stripe/StripeAPI.js ${GHOST_INSTALL}/current/core/server/services/stripe
COPY --chown=node:node ghost/core/core/server/services/stripe/StripeService.js ${GHOST_INSTALL}/current/core/server/services/stripe
COPY --chown=node:node ghost/core/core/server/services/stripe/WebhookController.js ${GHOST_INSTALL}/current/core/server/services/stripe
COPY --chown=node:node ghost/core/core/server/services/stripe/WebhookManager.js ${GHOST_INSTALL}/current/core/server/services/stripe
COPY --chown=node:node ghost/core/core/server/services/stripe/services/webhook/CheckoutSessionEventService.js ${GHOST_INSTALL}/current/core/server/services/stripe/services/webhook
COPY --chown=node:node ghost/core/core/server/api/endpoints/member-invoices.js ${GHOST_INSTALL}/current/core/server/api/endpoints
COPY --chown=node:node ghost/core/core/server/api/endpoints/content-products.js ${GHOST_INSTALL}/current/core/server/api/endpoints
COPY --chown=node:node ghost/core/core/server/api/endpoints/content-products-admin.js ${GHOST_INSTALL}/current/core/server/api/endpoints
# The Admin bundle is built on the host before `docker build`, not inside it:
# there is no Admin build step in this image, and the base image's own
# core/built/admin is upstream's build — it carries neither the JPY currency
# entry nor anything else local. Build it first with:
#   yarn nx run ghost-admin:build
#
# rm -rf first: Docker COPY merges into an existing directory rather than
# replacing it, so the base image's upstream files would otherwise survive
# alongside the local ones and leave a mixed bundle.
RUN rm -rf ${GHOST_INSTALL}/current/core/built/admin
COPY --chown=node:node ghost/core/core/built/admin ${GHOST_INSTALL}/current/core/built/admin

# Refuse to ship a development Admin bundle. `yarn dev` (ember serve) writes the
# five Admin-X entries as symlinks to ../../apps/*/dist — Docker COPY does not
# dereference symlinks, so they land dangling and every
# /ghost/assets/admin-x-*/<app>.js 404s, which the Admin surfaces as
# "Loading interrupted / Loadless" on the Settings screen. A production build
# (admin/lib/asset-delivery) copies real directories and hashes filenames.
# This guards against `yarn dev` having re-poisoned core/built/admin after the
# production build and before this build ran.
RUN set -eu; \
    for app in admin-x-demo admin-x-settings admin-x-activitypub posts stats; do \
      if [ -L "${GHOST_INSTALL}/current/core/built/admin/assets/$app" ]; then \
        echo "ERROR: assets/$app is a symlink — dev build"; exit 1; \
      fi; \
      if [ ! -f "${GHOST_INSTALL}/current/core/built/admin/assets/$app/$app.js" ]; then \
        echo "ERROR: assets/$app/$app.js is missing"; exit 1; \
      fi; \
    done; \
    if grep -q 'ember-cli-live-reload' "${GHOST_INSTALL}/current/core/built/admin/index.html"; then \
      echo "ERROR: index.html references ember-cli-live-reload — dev build"; exit 1; \
    fi; \
    if ! grep -q '%22environment%22%3A%22production%22' "${GHOST_INSTALL}/current/core/built/admin/index.html"; then \
      echo "ERROR: index.html is not an environment=production build"; exit 1; \
    fi; \
    if ! ls "${GHOST_INSTALL}/current/core/built/admin/assets" | grep -qE '^ghost-[0-9a-f]{16,}\.js$'; then \
      echo "ERROR: no hashed ghost-<hash>.js — dev build"; exit 1; \
    fi; \
    echo "OK: production Admin bundle with 5 dereferenced Admin-X apps"
COPY --chown=node:node ghost/core/core/server/services/url/config.js ${GHOST_INSTALL}/current/core/server/services/url
COPY --chown=node:node ghost/core/core/server/web/api/endpoints/admin ${GHOST_INSTALL}/current/core/server/web/api/endpoints/admin
COPY --chown=node:node ghost/core/core/server/web/api/endpoints/content ${GHOST_INSTALL}/current/core/server/web/api/endpoints/content
COPY --chown=node:node ghost/core/core/server/web/members/app.js ${GHOST_INSTALL}/current/core/server/web/members/app.js
COPY --chown=node:node ghost/core/core/shared/config/overrides.json ${GHOST_INSTALL}/current/core/shared/config/overrides.json
COPY --chown=node:node ghost/core/core/boot.js ${GHOST_INSTALL}/current/core
COPY --chown=node:node ghost/core/core/server/services/social-comments ${GHOST_INSTALL}/current/core/server/services/social-comments
# メンション・推薦のメール（受信者の言葉。docs/mail-user-locale.md）
COPY --chown=node:node ghost/core/core/server/services/mentions-email-report/service.js ${GHOST_INSTALL}/current/core/server/services/mentions-email-report/
# ニュースレターの記事・サイトのリンクを front に（docs/mail-front-links.md §4.6）
COPY --chown=node:node ghost/core/core/server/services/email-service/EmailServiceWrapper.js ${GHOST_INSTALL}/current/core/server/services/email-service/
COPY --chown=node:node ghost/core/core/server/services/recommendations/RecommendationServiceWrapper.js ${GHOST_INSTALL}/current/core/server/services/recommendations/
COPY --chown=node:node ghost/core/core/server/services/post-search-index ${GHOST_INSTALL}/current/core/server/services/post-search-index
COPY --chown=node:node ghost/core/core/server/services/post-media-index ${GHOST_INSTALL}/current/core/server/services/post-media-index
COPY --chown=node:node ghost/core/core/server/adapters/scheduling/post-scheduling/PostScheduler.js ${GHOST_INSTALL}/current/core/server/adapters/scheduling/post-scheduling
COPY --chown=node:node ghost/core/core/server/lib/common ${GHOST_INSTALL}/current/core/server/lib/common
# lib/person-graph・lib/person-story は古い person の API と一緒に消した（2026-11-28）
COPY --chown=node:node ghost/core/core/server/lib/lexical.js ${GHOST_INSTALL}/current/core/server/lib

# Install dependencies as node user
RUN set -eux; \
    cd ${GHOST_INSTALL}/current && \
    # Reinstall
    rm -rf node_modules; \
    gosu node yarn --production --force; \
    gosu node yarn cache clean; \
    gosu node npm cache clean --force; \
    npm cache clean --force; \
    rm -rv /tmp/yarn*; \
    # psl ships an empty `.env` (0 bytes). The tenant deploy (scripts/tenant/deploy-app.mjs,
    # P20) refuses any image containing a `.env`, so drop it in this same layer — removing it
    # in a later RUN would still leave it in this layer of `docker save`.
    rm -f node_modules/psl/.env;

# The dependency install above recreates node_modules, so custom members-api
# modules must be overlaid after it completes.
COPY --chown=node:node ghost/members-api/lib/controllers/MemberController.js ${GHOST_INSTALL}/current/node_modules/@tryghost/members-api/lib/controllers/
COPY --chown=node:node ghost/members-api/lib/controllers/RouterController.js ${GHOST_INSTALL}/current/node_modules/@tryghost/members-api/lib/controllers/
COPY --chown=node:node ghost/members-api/lib/repositories/MemberRepository.js ${GHOST_INSTALL}/current/node_modules/@tryghost/members-api/lib/repositories/
COPY --chown=node:node ghost/members-api/lib/services/PaymentsService.js ${GHOST_INSTALL}/current/node_modules/@tryghost/members-api/lib/services/
# 会員の 6 桁のコード: includeOTC を渡す members-api.js、6 桁をメールに入れる magic-link、メールの言葉（i18n）
COPY --chown=node:node ghost/members-api/lib/members-api.js ${GHOST_INSTALL}/current/node_modules/@tryghost/members-api/lib/
COPY --chown=node:node ghost/magic-link/lib/MagicLink.js ${GHOST_INSTALL}/current/node_modules/@tryghost/magic-link/lib/
# 会員のメールを画面の言葉で: front が送る locale を読む小さな関数（RouterController・MemberController が使う）
COPY --chown=node:node ghost/members-api/lib/screen-locale.js ${GHOST_INSTALL}/current/node_modules/@tryghost/members-api/lib/
# ニュースレターの記事・サイトのリンクを front に（node_modules は上の再インストールで作り直されるので、その後に重ねる）
COPY --chown=node:node ghost/email-service/lib/EmailRenderer.js ${GHOST_INSTALL}/current/node_modules/@tryghost/email-service/lib/
COPY --chown=node:node ghost/i18n/locales ${GHOST_INSTALL}/current/node_modules/@tryghost/i18n/locales
# 6 桁のコード（スタッフ・会員）のファイルがイメージに入っているか、ビルドの時に確かめる
# （COPY は書いたものだけを上書きするので、書き忘れると配布先で起動しない。#62・#63 で 2 回起きかけた）
RUN set -eux; \
    cd ${GHOST_INSTALL}/current; \
    test -f core/server/services/auth/password-reset-code.js; \
    test -f core/server/services/auth/invitation-code.js; \
    grep -q invitationCode core/server/services/invites/Invites.js; \
    grep -q inviteCodeVerifyPerEmail core/server/web/shared/middleware/brute.js; \
    grep -q inviteInfoPerIp core/server/web/shared/middleware/brute.js; \
    grep -q "status: 'accepted'" core/server/services/invitations/accept.js; \
    test -f core/server/services/invitations/group-invite.js; \
    test -f core/server/data/migrations/versions/5.116/2026-11-15-00-00-00-add-invites-group-id.js; \
    test -f core/server/api/endpoints/utils/media-avatar-payload.js; \
    test -f core/server/data/migrations/versions/5.116/2026-11-30-00-00-00-add-media-job-cost-columns.js; \
    grep -q media_avatar core/server/api/endpoints/social-ai-media-jobs.js; \
    test -f core/server/api/endpoints/utils/video-job-payload.js; \
    grep -q VIDEO_JOB_I2V_ENABLED core/server/api/endpoints/utils/video-job-payload.js; \
    grep -q VIDEO_JOB_T2V_ENABLED core/server/api/endpoints/utils/video-job-payload.js; \
    test -f core/server/api/endpoints/utils/video-job-budget.js; \
    grep -q VIDEO_JOB_MONTHLY_MAX_COST_USD core/server/api/endpoints/utils/video-job-budget.js; \
    grep -q getSiteUrl node_modules/@tryghost/email-service/lib/EmailRenderer.js; \
    test -f core/server/api/endpoints/utils/video-asset-access.js; \
    test -f core/server/api/endpoints/utils/video-limits.js; \
    test -f core/server/api/endpoints/social-ai-video-jobs.js; \
    test -f core/server/data/migrations/versions/5.116/2026-11-25-00-00-06-add-video-job-cost-columns.js; \
    test -f core/server/api/endpoints/utils/explainer-payload.js; \
    test -f core/server/api/endpoints/utils/explainer-math.js; \
    test -f core/server/api/endpoints/utils/bgm-tracks.js; \
    test -f core/server/api/endpoints/social-bgm.js; \
    test -f core/server/data/migrations/versions/5.116/2026-12-06-00-00-00-add-social-bgm-tracks-table.js; \
    grep -q "owner_scope: 'bgm'" core/server/services/Users.js; \
    node -e "for (const p of ['video-job-payload','video-job-budget','media-avatar-payload','video-asset-access','video-limits','explainer-payload','explainer-math','bgm-tracks']) require('./core/server/api/endpoints/utils/' + p)"; \
    grep -q 'group_id: {type' core/server/data/schema/schema.js; \
    test -f core/server/services/members/SingleUseTokenProvider.js; \
    grep -q memberOtcVerifyPerRef core/server/web/shared/middleware/brute.js; \
    grep -q codeAttempts core/server/web/shared/middleware/api/spam-prevention.js; \
    grep -q createWithRef node_modules/@tryghost/magic-link/lib/MagicLink.js; \
    test -f node_modules/@tryghost/members-api/lib/screen-locale.js; \
    grep -q screenLocale node_modules/@tryghost/members-api/lib/controllers/RouterController.js; \
    grep -q screenLocale node_modules/@tryghost/members-api/lib/controllers/MemberController.js; \
    grep -q 'locale ? \[otc, locale\]' node_modules/@tryghost/magic-link/lib/MagicLink.js; \
    grep -q tFor core/server/services/members/api.js; \
    grep -q includeOTC node_modules/@tryghost/members-api/lib/members-api.js; \
    grep -q includeOTC node_modules/@tryghost/members-api/lib/controllers/RouterController.js; \
    test -f core/server/services/lib/front-logo.js; \
    grep -q my_config core/server/services/lib/front-logo.js; \
    grep -q frontLogoUrl core/server/services/lib/EmailContentGenerator.js; \
    grep -q toFrontUrl core/server/services/lib/EmailContentGenerator.js; \
    grep -q 'toFront(resetLink)' core/server/services/mail/templates/invite-user.html; \
    if grep -rqE 'process\.env\.' core/server/services/mail/templates/; then echo 'mail templates still read process.env directly' >&2; exit 1; fi; \
    test -f core/server/services/lib/mail-i18n.js; \
    grep -q inviteMailCopy core/server/services/invites/Invites.js; \
    grep -q copy.lead core/server/services/mail/templates/invite-user.html; \
    grep -q 'Click here to activate your account' node_modules/@tryghost/i18n/locales/ja/ghost.json; \
    grep -q frontLogoUrl core/server/services/mail/templates/invite-user.html; \
    for f in invite-user invite-user-by-api-key reset-password; do \
      test -f "core/server/services/mail/templates/$f.html"; \
      if grep -qE "is using Ghost|No idea what Ghost is|Welcome to Ghost|ghost\.org\"" "core/server/services/mail/templates/$f.html"; then echo "$f.html still mentions Ghost" >&2; exit 1; fi; \
    done; \
    grep -q frontLogoUrl core/server/services/api-version-compatibility/templates/generic-mismatch.html; \
    grep -q getFrontLogoUrl core/server/data/importer/email-template.js; \
    grep -q getFrontLogoUrl core/server/services/members/importer/email-template.js; \
    grep -q siteIconOrFrontLogo core/server/services/auth/session/index.js; \
    grep -q siteIconOrFrontLogo core/server/services/staff/StaffServiceEmails.js; \
    grep -q logoUrl core/server/services/staff/email-templates/new-milestone-received.hbs

WORKDIR $GHOST_INSTALL
VOLUME $GHOST_CONTENT

COPY .docker/prd.docker-entrypoint.sh /usr/local/bin
ENTRYPOINT ["docker-entrypoint.sh"]

EXPOSE 2368
CMD ["node", "current/index.js"]

// ギャラリーの「プロジェクトのもの」の決まり（GET /social/gallery/project の絞り込み）。
// social-gallery.js の一覧と、思い出アルバムの写真の確かめ（utils/photo-album-jobs.js の viewableGalleryIds）が同じものを使う。
// どの関数も knex の where の中で `fn.call(this, ...)` として呼ぶ（this が組み立て中の条件）。表の別名は sma。

/**
 * chart_jobs・user・group の一覧に加わる、ジョブの成果物の owner_scope（chart_jobs の一覧はこれと chart_jobs）。
 * video_jobs: Video family (social-ai-video-jobs linkAssets): the rows carry the job's user_id / group_id /
 * project_id, so the user, group and project filters pick them up as they are (the project listing also shows
 * every row of a video job of that project). There is no per-job listing (no 'video_jobs' target / 'videojobs'
 * action) yet. A browser upload never writes these rows: an unknown target such as 'video_jobs' falls back to
 * the user scope in resolveGalleryScope; only linkAssets writes them.
 */
const JOB_OWNER_SCOPES = ['content_bundles', 'media_jobs', 'deepzoom', 'news_jobs', 'video_jobs'];

/** owner_scope の条件に、ジョブの成果物の種類を足す（呼ぶ前に this.where('sma.owner_scope', scope)） */
function orWhereJobOwnerScopes() {
    for (const scope of JOB_OWNER_SCOPES) {
        this.orWhere('sma.owner_scope', scope);
    }
}

/** その人のもの: 自分で上げた行、または自分のジョブ（chart・content bundle・media・deep zoom・news）の行 */
function whereOwnedBy(userId) {
    this.where('sma.user_id', userId).orWhereExists(function () {
        this.select(1)
            .from('social_ai_chart_jobs as caj')
            .whereRaw('caj.id = sma.chart_job_id')
            .andWhere('caj.user_id', userId);
    }).orWhereExists(function () {
        this.select(1)
            .from('social_ai_content_bundle_jobs as cbj')
            .whereRaw('cbj.id = sma.content_bundle_job_id')
            .andWhere('cbj.user_id', userId);
    }).orWhereExists(function () {
        this.select(1)
            .from('social_ai_media_jobs as mj')
            .whereRaw('mj.id = sma.job_id')
            .andWhere('mj.user_id', userId);
    }).orWhereExists(function () {
        this.select(1)
            .from('social_ai_dzi_jobs as dzj')
            .whereRaw('dzj.id = sma.dzi_job_id')
            .andWhere('dzj.user_id', userId);
    }).orWhereExists(function () {
        // News Agent family — same reasoning as chart: the worker
        // writes artifacts with a null user_id, so ownership is
        // resolved through the OWNING news job.
        this.select(1)
            .from('social_ai_news_jobs as nj')
            .whereRaw('nj.id = sma.news_job_id')
            .andWhere('nj.user_id', userId);
    });
}

/** そのプロジェクトのジョブの行（プロジェクトを読める人みなに見せる。一覧ではプロジェクトの読む確かめの後だけ） */
function orWhereMadeForProject(projectId) {
    // Project listing only (the caller already passed the project
    // read check): a job of THIS project shows its result rows to
    // everyone who can read the project, e.g. the other members of
    // a group project, not only to the job's creator.
    // chart_job_id / news_job_id are checked on upload (finalize:
    // an existing job of the row's project the caller can read)
    // and video_job_id is written by video-jobs linkAssets only.
    // job_id / content_bundle_job_id / dzi_job_id are not checked
    // on upload, so for those the row must be written as the
    // job's user (the job's own rows; null for both from an
    // integration).
    const sameUserAsJob = function (jobAlias) {
        this.whereRaw(`sma.user_id = ${jobAlias}.user_id`).orWhere(function () {
            this.whereNull('sma.user_id').whereNull(`${jobAlias}.user_id`);
        });
    };
    [
        ['social_ai_chart_jobs', 'chart_job_id', false],
        ['social_ai_content_bundle_jobs', 'content_bundle_job_id', true],
        ['social_ai_media_jobs', 'job_id', true],
        ['social_ai_news_jobs', 'news_job_id', false],
        ['social_ai_video_jobs', 'video_job_id', false]
    ].forEach(([jobTable, assetColumn, checkUser]) => {
        this.orWhereExists(function () {
            this.select(1)
                .from(`${jobTable} as pj`)
                .whereRaw(`pj.id = sma.${assetColumn}`)
                .andWhere('pj.project_id', projectId);
            if (checkUser) {
                this.andWhere(function () {
                    sameUserAsJob.call(this, 'pj');
                });
            }
        });
    });
    // dzi jobs have no project_id column: they join projects
    // through the social_ai_dzi_job_projects junction.
    this.orWhereExists(function () {
        this.select(1)
            .from('social_ai_dzi_job_projects as pjp')
            .join('social_ai_dzi_jobs as pdj', 'pdj.id', 'pjp.dzi_job_id')
            .whereRaw('pjp.dzi_job_id = sma.dzi_job_id')
            .andWhere('pjp.project_id', projectId)
            .andWhere(function () {
                sameUserAsJob.call(this, 'pdj');
            });
    });
    // H3: a chart / news / video job's results in a project stay
    // after the job is deleted, with the old job id (linkAssets
    // writes them as the job's user). Such a row is shown when it
    // is tagged with this project and its job no longer exists.
    // These three links cannot name a job that never existed or a
    // job of another project (see above), so a row like this was
    // the deleted job's.
    this.orWhere(function () {
        this.where('sma.project_id', projectId)
            .where(function () {
                [
                    ['social_ai_chart_jobs', 'chart_job_id'],
                    ['social_ai_news_jobs', 'news_job_id'],
                    ['social_ai_video_jobs', 'video_job_id']
                ].forEach(([jobTable, assetColumn]) => {
                    this.orWhere(function () {
                        this.whereNotNull(`sma.${assetColumn}`).whereNotExists(function () {
                            this.select(1)
                                .from(`${jobTable} as gj`)
                                .whereRaw(`gj.id = sma.${assetColumn}`);
                        });
                    });
                });
            });
    });
}

/**
 * Project artifacts = rows tagged directly (project_id, e.g. direct
 * uploads) OR produced by a job of this project (chart_job_id -> project).
 */
function whereInProject(projectId) {
    this.where('sma.project_id', projectId).orWhereExists(function () {
        this.select(1)
            .from('social_ai_chart_jobs as pcaj')
            .whereRaw('pcaj.id = sma.chart_job_id')
            .andWhere('pcaj.project_id', projectId);
    }).orWhereExists(function () {
        this.select(1)
            .from('social_ai_content_bundle_jobs as pcbj')
            .whereRaw('pcbj.id = sma.content_bundle_job_id')
            .andWhere('pcbj.project_id', projectId);
    }).orWhereExists(function () {
        this.select(1)
            .from('social_ai_media_jobs as pmj')
            .whereRaw('pmj.id = sma.job_id')
            .andWhere('pmj.project_id', projectId);
    }).orWhereExists(function () {
        this.select(1)
            .from('social_ai_dzi_job_projects as pdjp')
            .whereRaw('pdjp.dzi_job_id = sma.dzi_job_id')
            .andWhere('pdjp.project_id', projectId);
    }).orWhereExists(function () {
        this.select(1)
            .from('social_ai_news_jobs as pnj')
            .whereRaw('pnj.id = sma.news_job_id')
            .andWhere('pnj.project_id', projectId);
    });
}

module.exports = {JOB_OWNER_SCOPES, orWhereJobOwnerScopes, whereOwnedBy, orWhereMadeForProject, whereInProject};

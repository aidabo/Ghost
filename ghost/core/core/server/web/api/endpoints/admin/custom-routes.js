const api = require('../../../../api').endpoints;
const {http} = require('@tryghost/api-framework');
const bodyParser = require('body-parser');
const mw = require('./middleware');
const contentProducts = require('../../../../api/endpoints/content-products-admin');
const memberPostSearch = require('../../../../api/endpoints/member-post-search');
const postReads = require('../../../../api/endpoints/post-reads');
const jichitaiOfficers = require('../../../../api/endpoints/jichitai-officers');
const jichitaiFees = require('../../../../api/endpoints/jichitai-fees');
const jichitaiAiPhotoReads = require('../../../../api/endpoints/jichitai-ai-photo-reads');
const jichitaiDeposits = require('../../../../api/endpoints/jichitai-deposits');
const jichitaiDonations = require('../../../../api/endpoints/jichitai-donations');
const jichitaiSchedule = require('../../../../api/endpoints/jichitai-schedule');
const jichitaiEventShifts = require('../../../../api/endpoints/jichitai-event-shifts');
const jichitaiBudgets = require('../../../../api/endpoints/jichitai-budgets');
const jichitaiCleaning = require('../../../../api/endpoints/jichitai-cleaning');
const jichitaiAssets = require('../../../../api/endpoints/jichitai-assets');
const jichitaiGeneralMeetings = require('../../../../api/endpoints/jichitai-general-meetings');
const {requireDeskRole} = require('../../../../api/endpoints/utils/jichitai-desk-role');

/**
 * @returns {import('express').Router}
 */
module.exports = function customApiRoutes(router) {
    // Post の既読の集計（人数だけ。誰が読んだかは返さない）
    router.get('/post-reads/:post_id', mw.authAdminApi, postReads.summary);

    // 自治会の役員の名簿（机）。電話はここに置く（my_config には置かない）。
    // authAdminApi は「ログイン」しか見ないので、電話・メモを扱うこの口は requireDeskRole で役割も絞る
    // （Contributor・Author は不可。会長・会計などの役職では絞らない）。
    router.get('/jichitai/officers', mw.authAdminApi, requireDeskRole, jichitaiOfficers.deskList);
    router.post('/jichitai/officers', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiOfficers.add);
    router.put('/jichitai/officers/:id', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiOfficers.edit);
    router.del('/jichitai/officers/:id', mw.authAdminApi, requireDeskRole, jichitaiOfficers.destroy);

    // 自治会の会費（机。staff セッション＋役割）。お金の決まりは 5.4（下書き → 提出 → 確定、訂正は取り消しの行）
    router.get('/jichitai/households', mw.authAdminApi, requireDeskRole, jichitaiFees.householdsList);
    router.post('/jichitai/households', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiFees.householdAdd);
    router.put('/jichitai/households/:id', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiFees.householdEdit);
    router.del('/jichitai/households/:id', mw.authAdminApi, requireDeskRole, jichitaiFees.householdDestroy);

    router.get('/jichitai/fee-rounds', mw.authAdminApi, requireDeskRole, jichitaiFees.roundsList);
    router.post('/jichitai/fee-rounds', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiFees.roundAdd);
    router.put('/jichitai/fee-rounds/:id', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiFees.roundEdit);

    router.get('/jichitai/deposits', mw.authAdminApi, requireDeskRole, jichitaiDeposits.deskList);
    router.post('/jichitai/deposits', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiDeposits.add);
    router.put('/jichitai/deposits/:id', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiDeposits.edit);
    router.del('/jichitai/deposits/:id', mw.authAdminApi, requireDeskRole, jichitaiDeposits.destroy);

    // AI で読んだ写真の回数（費用の歯止め。上限は Host の環境変数）
    router.get('/jichitai/ai-photo-reads', mw.authAdminApi, requireDeskRole, jichitaiAiPhotoReads.deskGet);
    router.post('/jichitai/ai-photo-reads', bodyParser.json({limit: '8kb'}), mw.authAdminApi, requireDeskRole, jichitaiAiPhotoReads.reserve);

    router.get('/jichitai/fee-payments', mw.authAdminApi, requireDeskRole, jichitaiFees.paymentsList);
    router.post('/jichitai/fee-payments', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiFees.paymentAdd);
    router.put('/jichitai/fee-payments/:id', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiFees.paymentEdit);
    router.post('/jichitai/fee-payments/:id/submit', mw.authAdminApi, requireDeskRole, jichitaiFees.paymentSubmit);
    router.post('/jichitai/fee-payments/:id/return', mw.authAdminApi, requireDeskRole, jichitaiFees.paymentReturn);
    router.post('/jichitai/fee-payments/:id/confirm', mw.authAdminApi, requireDeskRole, jichitaiFees.paymentConfirm);
    router.post('/jichitai/fee-payments/:id/reverse', mw.authAdminApi, requireDeskRole, jichitaiFees.paymentReverse);

    // 会員と世帯の結び（机）。会員は Ghost の member（1 人 1 世帯）
    router.get('/jichitai/member-households', mw.authAdminApi, requireDeskRole, jichitaiFees.memberHouseholdsList);
    router.put('/jichitai/member-households/:member_id', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiFees.memberHouseholdSet);
    router.del('/jichitai/member-households/:member_id', mw.authAdminApi, requireDeskRole, jichitaiFees.memberHouseholdDelete);

    // 自治会の年間予定・ToDo・理事会の出欠（机。staff＋役割）。レジュメの本文は下書きの Post（#理事会）
    router.get('/jichitai/schedule-entries', mw.authAdminApi, requireDeskRole, jichitaiSchedule.entriesList);
    router.post('/jichitai/schedule-entries', bodyParser.json({limit: '64kb'}), mw.authAdminApi, requireDeskRole, jichitaiSchedule.entryAdd);
    router.post('/jichitai/schedule-entries/copy', bodyParser.json({limit: '16kb'}), mw.authAdminApi, requireDeskRole, jichitaiSchedule.entriesCopy);
    router.put('/jichitai/schedule-entries/:id', bodyParser.json({limit: '64kb'}), mw.authAdminApi, requireDeskRole, jichitaiSchedule.entryEdit);
    router.del('/jichitai/schedule-entries/:id', mw.authAdminApi, requireDeskRole, jichitaiSchedule.entryDestroy);

    router.get('/jichitai/todos', mw.authAdminApi, requireDeskRole, jichitaiSchedule.todosList);
    router.post('/jichitai/todos', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiSchedule.todoAdd);
    router.put('/jichitai/todos/:id', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiSchedule.todoEdit);
    router.post('/jichitai/todos/:id/done', mw.authAdminApi, requireDeskRole, jichitaiSchedule.todoDone);
    router.post('/jichitai/todos/:id/open', mw.authAdminApi, requireDeskRole, jichitaiSchedule.todoOpen);
    router.del('/jichitai/todos/:id', mw.authAdminApi, requireDeskRole, jichitaiSchedule.todoDestroy);

    router.get('/jichitai/meetings/:post_id/attendance', mw.authAdminApi, requireDeskRole, jichitaiSchedule.attendanceList);
    router.put('/jichitai/meetings/:post_id/attendance/:officer_id', bodyParser.json({limit: '8kb'}), mw.authAdminApi, requireDeskRole, jichitaiSchedule.attendanceSet);

    // 行事の当日表（時刻 × 何を × 役割。公開は is_public の行だけ）
    router.get('/jichitai/events/:post_id/shifts', mw.authAdminApi, requireDeskRole, jichitaiEventShifts.list);
    router.post('/jichitai/events/:post_id/shifts', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiEventShifts.add);
    router.put('/jichitai/events/:post_id/shifts/:id', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiEventShifts.edit);
    router.del('/jichitai/events/:post_id/shifts/:id', mw.authAdminApi, requireDeskRole, jichitaiEventShifts.destroy);

    // 予算（行事別）。机だけ（年度 × 科目 × 行事）。実績は出納帳から数える
    router.get('/jichitai/budgets', mw.authAdminApi, requireDeskRole, jichitaiBudgets.list);
    router.post('/jichitai/budgets', bodyParser.json({limit: '16kb'}), mw.authAdminApi, requireDeskRole, jichitaiBudgets.add);
    router.post('/jichitai/budgets/copy', bodyParser.json({limit: '8kb'}), mw.authAdminApi, requireDeskRole, jichitaiBudgets.copy);
    router.get('/jichitai/budgets/report', mw.authAdminApi, requireDeskRole, jichitaiBudgets.report);
    router.put('/jichitai/budgets/:id', bodyParser.json({limit: '16kb'}), mw.authAdminApi, requireDeskRole, jichitaiBudgets.edit);
    router.del('/jichitai/budgets/:id', mw.authAdminApi, requireDeskRole, jichitaiBudgets.destroy);

    // 主要財産・主要備品（監査資料の「財産報告」）。机だけ・公開しない。
    router.get('/jichitai/assets', mw.authAdminApi, requireDeskRole, jichitaiAssets.list);
    router.post('/jichitai/assets', bodyParser.json({limit: '16kb'}), mw.authAdminApi, requireDeskRole, jichitaiAssets.add);
    router.post('/jichitai/assets/import', bodyParser.json({limit: '2mb'}), mw.authAdminApi, requireDeskRole, jichitaiAssets.importAssets);
    router.put('/jichitai/assets/:id', bodyParser.json({limit: '16kb'}), mw.authAdminApi, requireDeskRole, jichitaiAssets.edit);
    router.del('/jichitai/assets/:id', mw.authAdminApi, requireDeskRole, jichitaiAssets.destroy);

    // 総会資料（総会 1 件と、その章立て）。役員だけ。章の本文は Post に持つ（ここは post_id だけ）。
    router.get('/jichitai/general-meetings', mw.authAdminApi, requireDeskRole, jichitaiGeneralMeetings.list);
    router.post('/jichitai/general-meetings', bodyParser.json({limit: '16kb'}), mw.authAdminApi, requireDeskRole, jichitaiGeneralMeetings.add);
    router.put('/jichitai/general-meetings/:id', bodyParser.json({limit: '16kb'}), mw.authAdminApi, requireDeskRole, jichitaiGeneralMeetings.edit);
    router.del('/jichitai/general-meetings/:id', mw.authAdminApi, requireDeskRole, jichitaiGeneralMeetings.destroy);
    router.get('/jichitai/general-meetings/:id/sections', mw.authAdminApi, requireDeskRole, jichitaiGeneralMeetings.sectionsList);
    router.post('/jichitai/general-meetings/:id/sections', bodyParser.json({limit: '16kb'}), mw.authAdminApi, requireDeskRole, jichitaiGeneralMeetings.sectionAdd);
    router.put('/jichitai/general-meetings/:id/sections/order', bodyParser.json({limit: '64kb'}), mw.authAdminApi, requireDeskRole, jichitaiGeneralMeetings.sectionsOrder);
    router.put('/jichitai/meeting-sections/:id', bodyParser.json({limit: '16kb'}), mw.authAdminApi, requireDeskRole, jichitaiGeneralMeetings.sectionEdit);
    router.del('/jichitai/meeting-sections/:id', mw.authAdminApi, requireDeskRole, jichitaiGeneralMeetings.sectionDestroy);

    // 清掃の当番（自治会館清掃。計画 jichitai-budget-cleaning-plan §2）。
    // 日付 × 班 で 1 行。公開しない（役員だけ）
    router.get('/jichitai/cleaning', mw.authAdminApi, requireDeskRole, jichitaiCleaning.list);
    router.post('/jichitai/cleaning', bodyParser.json({limit: '16kb'}), mw.authAdminApi, requireDeskRole, jichitaiCleaning.add);
    router.post('/jichitai/cleaning/copy', bodyParser.json({limit: '8kb'}), mw.authAdminApi, requireDeskRole, jichitaiCleaning.copy);
    router.put('/jichitai/cleaning/:id', bodyParser.json({limit: '16kb'}), mw.authAdminApi, requireDeskRole, jichitaiCleaning.edit);
    router.del('/jichitai/cleaning/:id', mw.authAdminApi, requireDeskRole, jichitaiCleaning.destroy);

    // 花代（寄付）。公開の口は is_public の行だけ・名前は publish_donor_name の行だけ
    router.get('/jichitai/donations', mw.authAdminApi, requireDeskRole, jichitaiDonations.list);
    router.post('/jichitai/donations', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiDonations.add);
    router.put('/jichitai/donations/:id', bodyParser.json({limit: '32kb'}), mw.authAdminApi, requireDeskRole, jichitaiDonations.edit);
    router.del('/jichitai/donations/:id', mw.authAdminApi, requireDeskRole, jichitaiDonations.destroy);

    // Update member last_seen_at via the existing LastSeenAtUpdater (throttled to once/day).
    // Called by the Next.js host when a subscriber member views a page, since the Ghost
    // monolithic frontend middleware (site.js) is bypassed in our Next.js setup.
    router.post('/members/track-view', mw.authAdminApi, async (req, res, next) => {
        try {
            const uuid = typeof req.body?.uuid === 'string' ? req.body.uuid.trim() : null;
            if (!uuid) {
                return res.status(400).json({errors: [{message: 'uuid is required'}]});
            }
            const membersEvents = require('../../../../services/members-events');
            if (membersEvents.lastSeenAtUpdater) {
                const db = require('../../../../data/db');
                const member = await db.knex('members').select('id').where('uuid', uuid).first();
                if (member) {
                    await membersEvents.lastSeenAtUpdater.updateLastSeenAtWithoutKnownLastSeen(member.id, new Date());
                }
            }
            return res.status(204).send();
        } catch (error) {
            return next(error);
        }
    });

    router.get('/content-products', mw.authAdminApi, contentProducts.browse);
    router.post('/content-products', bodyParser.json({limit: '2mb'}), mw.authAdminApi, contentProducts.add);
    router.put('/content-products/:id', bodyParser.json({limit: '2mb'}), mw.authAdminApi, contentProducts.edit);
    router.post('/content-products/:id/items', bodyParser.json({limit: '2mb'}), mw.authAdminApi, contentProducts.addItem);
    router.delete('/content-products/:id/items/:itemId', mw.authAdminApi, contentProducts.deleteItem);
    router.post('/member-posts/search', bodyParser.json({limit: '1mb'}), mw.authAdminApi, memberPostSearch.search);
    // bookmarks
    // post search index (admin: includes drafts / non-public, for logged-in surfaces)
    // NOTE: mounted under /search/* — NOT /posts/* — because the core `/posts/:id`
    // route is registered before customApi() and would otherwise capture
    // `/posts/search-index` as id="search-index" (422 on the 24-hex id validator).
    router.get('/search/posts', mw.authAdminApi, http(api.postsSearchIndex.search));

    router.get('/social/bookmarks', mw.authAdminApi, http(api.socialBookmarks.browse));
    router.get('/social/bookmarks/:id', mw.authAdminApi, http(api.socialBookmarks.read));
    router.post('/social/bookmarks', mw.authAdminApi, http(api.socialBookmarks.add));
    router.del('/social/bookmarks/:id', mw.authAdminApi, http(api.socialBookmarks.destroy));

    // forwards
    router.get('/social/forwards', mw.authAdminApi, http(api.socialForwards.browse));
    router.get('/social/forwards/:id', mw.authAdminApi, http(api.socialForwards.read));
    router.post('/social/forwards', mw.authAdminApi, http(api.socialForwards.add));
    router.del('/social/forwards/:id', mw.authAdminApi, http(api.socialForwards.destroy));

    //follows
    router.get('/social/follows', mw.authAdminApi, http(api.socialFollows.browse));
    router.get('/social/follows/:id', mw.authAdminApi, http(api.socialFollows.read));
    router.post('/social/follows', mw.authAdminApi, http(api.socialFollows.add));
    router.del('/social/follows/:id', mw.authAdminApi, http(api.socialFollows.destroy));

    //favors
    router.get('/social/favors', mw.authAdminApi, http(api.socialFavors.browse));
    router.get('/social/favors/:id', mw.authAdminApi, http(api.socialFavors.read));
    router.post('/social/favors', mw.authAdminApi, http(api.socialFavors.add));
    router.del('/social/favors/:id', mw.authAdminApi, http(api.socialFavors.destroy));

    //social groups
    router.get('/social/groups', mw.authAdminApi, http(api.socialGroups.browse));
    router.get('/social/groups/:id', mw.authAdminApi, http(api.socialGroups.read));
    router.get('/social/groups_count', mw.authAdminApi, http(api.socialGroups.count));
    router.post('/social/groups', mw.authAdminApi, http(api.socialGroups.add));
    router.put('/social/groups/:id', mw.authAdminApi, http(api.socialGroups.edit));
    router.del('/social/groups/:id', mw.authAdminApi, http(api.socialGroups.destroy));

    //social group members
    router.get('/social/members', mw.authAdminApi, http(api.socialGroupMembers.browse));
    router.get('/social/members/:id', mw.authAdminApi, http(api.socialGroupMembers.read));
    router.post('/social/members', mw.authAdminApi, http(api.socialGroupMembers.add));
    router.put('/social/members/:id', mw.authAdminApi, http(api.socialGroupMembers.edit));
    router.del('/social/members/:id', mw.authAdminApi, http(api.socialGroupMembers.destroy));

    // ## Tags
    router.get('/tags/all/count', mw.authAdminApi, http(api.tags.count));

    // ## social comments
    router.get('/social/comments/post/:post_id', mw.authAdminApi, http(api.socialComments.browse));
    router.get('/social/comments/:id/replies', mw.authAdminApi, http(api.socialComments.replies));

    router.post('/social/comments/post', mw.authAdminApi, http(api.socialComments.add));
    router.get('/social/comments/:id', mw.authAdminApi, http(api.socialComments.read));
    router.put('/social/comments/:id', mw.authAdminApi, http(api.socialComments.edit));

    router.post('/social/comments/:id/like', mw.authAdminApi, http(api.socialComments.like));
    router.post('/social/comments/:id/unlike', mw.authAdminApi, http(api.socialComments.unlike));
    router.post('/social/comments/:id/report', mw.authAdminApi, http(api.socialComments.report));

    router.get('/social/comments/counts/:ids', mw.authAdminApi, http(api.socialComments.counts));

    // ## for Admin user
    router.get('/social/comments/status/:post_id', mw.authAdminApi, http(api.socialCommentReports.browse));
    router.put('/social/comments/:id/status', mw.authAdminApi, http(api.socialCommentReports.edit));
    router.get('/social/comments/:id/new-replies', mw.authAdminApi, http(api.socialCommentReplies.browse));

    router.get('/social/components', mw.authAdminApi, http(api.socialComponents.browse));
    router.get('/social/components/:id', mw.authAdminApi, http(api.socialComponents.read));
    router.post('/social/components', mw.authAdminApi, http(api.socialComponents.add));
    router.put('/social/components/:id', mw.authAdminApi, http(api.socialComponents.edit));
    router.del('/social/components/:id', mw.authAdminApi, http(api.socialComponents.destroy));

    router.get('/social/charts', mw.authAdminApi, http(api.socialCharts.browse));
    router.get('/social/charts/:id', mw.authAdminApi, http(api.socialCharts.read));
    router.post('/social/charts', mw.authAdminApi, http(api.socialCharts.add));
    router.put('/social/charts/:id', mw.authAdminApi, http(api.socialCharts.edit));
    router.del('/social/charts/:id', mw.authAdminApi, http(api.socialCharts.destroy));

    router.get('/social/postcomponents', mw.authAdminApi, http(api.socialPostComponents.browse));
    router.get('/social/postcomponents/:id', mw.authAdminApi, http(api.socialPostComponents.read));
    router.post('/social/postcomponents', mw.authAdminApi, http(api.socialPostComponents.add));
    router.put('/social/postcomponents/:id', mw.authAdminApi, http(api.socialPostComponents.edit));
    router.del('/social/postcomponents/:id', mw.authAdminApi, http(api.socialPostComponents.destroy));

    // ## lambda logs
    router.get('/social/userlogs', mw.authAdminApi, http(api.socialUserLogs.browse));
    router.get('/social/userlogs/:id', mw.authAdminApi, http(api.socialUserLogs.read));
    router.post('/social/userlogs', mw.authAdminApi, http(api.socialUserLogs.add));
    router.put('/social/userlogs/:id', mw.authAdminApi, http(api.socialUserLogs.edit));
    router.del('/social/userlogs/:id', mw.authAdminApi, http(api.socialUserLogs.destroy));

    // ## gallery
    router.get('/social/gallery/chartjobs', mw.authAdminApi, http(api.socialGallery.chartjobs));
    router.get('/social/gallery/chartjobs/', mw.authAdminApi, http(api.socialGallery.chartjobs));

    // News Agent artifacts (owner_scope='news_jobs'). Separate route from
    // chartjobs — the families never share a job id or a scope.
    router.get('/social/gallery/newsjobs', mw.authAdminApi, http(api.socialGallery.newsjobs));
    router.get('/social/gallery/newsjobs/', mw.authAdminApi, http(api.socialGallery.newsjobs));
    // Project-scoped gallery (all media of a project).
    router.get('/social/gallery/project', mw.authAdminApi, http(api.socialGallery.project));
    router.get('/social/gallery/project/', mw.authAdminApi, http(api.socialGallery.project));
    // Distinct projects a job's uploaded assets belong to (job_id / job_ids).
    router.get('/social/gallery/job-projects', mw.authAdminApi, http(api.socialGallery.jobProjects));
    router.get('/social/gallery/job-projects/', mw.authAdminApi, http(api.socialGallery.jobProjects));
    // Delete ONE gallery asset (social_media_assets) by id — chart-job gallery delete icon.
    router.put('/social/gallery/assets/:id/name', mw.authAdminApi, http(api.socialGallery.renameAsset));
    router.put('/social/gallery/assets/:id/name/', mw.authAdminApi, http(api.socialGallery.renameAsset));
    router.delete('/social/gallery/assets/:id', mw.authAdminApi, http(api.socialGallery.destroyAsset));
    router.delete('/social/gallery/assets/:id/', mw.authAdminApi, http(api.socialGallery.destroyAsset));
    router.get('/social/gallery/user', mw.authAdminApi, http(api.socialGallery.user));
    router.get('/social/gallery/user/', mw.authAdminApi, http(api.socialGallery.user));
    router.get('/social/gallery/group', mw.authAdminApi, http(api.socialGallery.group));
    router.get('/social/gallery/group/', mw.authAdminApi, http(api.socialGallery.group));
    router.get('/social/gallery/group/:id', mw.authAdminApi, http(api.socialGallery.group));
    router.get('/social/gallery/group/:id/', mw.authAdminApi, http(api.socialGallery.group));
    router.get('/social/gallery/property', mw.authAdminApi, http(api.socialGallery.property));
    router.get('/social/gallery/property/', mw.authAdminApi, http(api.socialGallery.property));
    router.get('/social/gallery/property/:id', mw.authAdminApi, http(api.socialGallery.property));
    router.get('/social/gallery/property/:id/', mw.authAdminApi, http(api.socialGallery.property));
    router.post('/social/gallery/presign', mw.authAdminApi, http(api.socialGallery.presign));
    router.post('/social/gallery/presign/', mw.authAdminApi, http(api.socialGallery.presign));
    router.post('/social/gallery/finalize', mw.authAdminApi, http(api.socialGallery.finalize));
    router.post('/social/gallery/finalize/', mw.authAdminApi, http(api.socialGallery.finalize));
    // Copy one of the caller's gallery assets into a project (user gallery -> project).
    router.post('/social/gallery/copy-to-project', mw.authAdminApi, http(api.socialGallery.copyToProject));
    router.post('/social/gallery/copy-to-project/', mw.authAdminApi, http(api.socialGallery.copyToProject));
    // Copy one of the caller's gallery assets into a chart job's artifacts (user gallery -> job).
    router.post('/social/gallery/copy-to-job', mw.authAdminApi, http(api.socialGallery.copyToJob));
    router.post('/social/gallery/copy-to-job/', mw.authAdminApi, http(api.socialGallery.copyToJob));
    router.post('/social/gallery/sync-tags', mw.authAdminApi, http(api.socialGallery.syncTags));
    router.post('/social/gallery/sync-tags/', mw.authAdminApi, http(api.socialGallery.syncTags));
    router.put('/social/gallery/tag', mw.authAdminApi, http(api.socialGallery.updateTag));
    router.put('/social/gallery/tag/', mw.authAdminApi, http(api.socialGallery.updateTag));

    // ## photo albums（思い出のアルバム。memory-album-plan §8・§9）
    router.get('/social/photo-albums', mw.authAdminApi, http(api.socialPhotoAlbums.browse));
    router.get('/social/photo-albums/', mw.authAdminApi, http(api.socialPhotoAlbums.browse));
    router.post('/social/photo-albums', mw.authAdminApi, http(api.socialPhotoAlbums.add));
    router.post('/social/photo-albums/', mw.authAdminApi, http(api.socialPhotoAlbums.add));
    router.get('/social/photo-albums/:id', mw.authAdminApi, http(api.socialPhotoAlbums.read));
    router.get('/social/photo-albums/:id/', mw.authAdminApi, http(api.socialPhotoAlbums.read));
    router.put('/social/photo-albums/:id', mw.authAdminApi, http(api.socialPhotoAlbums.edit));
    router.put('/social/photo-albums/:id/', mw.authAdminApi, http(api.socialPhotoAlbums.edit));
    router.del('/social/photo-albums/:id', mw.authAdminApi, http(api.socialPhotoAlbums.destroy));
    router.del('/social/photo-albums/:id/', mw.authAdminApi, http(api.socialPhotoAlbums.destroy));
    // PDF のジョブ（§7 のやり方 B・PR 4）。作る・確かめるはアルバムの口、worker の口は social/ai/album/jobs
    router.post('/social/photo-albums/:id/pdf-job', mw.authAdminApi, http(api.socialPhotoAlbums.pdfJob));
    router.post('/social/photo-albums/:id/pdf-job/', mw.authAdminApi, http(api.socialPhotoAlbums.pdfJob));
    router.get('/social/photo-albums/:id/pdf', mw.authAdminApi, http(api.socialPhotoAlbums.pdf));
    router.get('/social/photo-albums/:id/pdf/', mw.authAdminApi, http(api.socialPhotoAlbums.pdf));
    router.post('/social/ai/album/jobs/claim', mw.authAdminApi, http(api.socialAiAlbumJobs.claim));
    router.post('/social/ai/album/jobs/claim/', mw.authAdminApi, http(api.socialAiAlbumJobs.claim));
    router.post('/social/ai/album/jobs/content', mw.authAdminApi, http(api.socialAiAlbumJobs.content));
    router.post('/social/ai/album/jobs/content/', mw.authAdminApi, http(api.socialAiAlbumJobs.content));
    router.post('/social/ai/album/jobs/:id/progress', mw.authAdminApi, http(api.socialAiAlbumJobs.progress));
    router.post('/social/ai/album/jobs/:id/complete', mw.authAdminApi, http(api.socialAiAlbumJobs.complete));
    router.post('/social/ai/album/jobs/:id/fail', mw.authAdminApi, http(api.socialAiAlbumJobs.fail));

    // 印刷の依頼（郵送。memory-album-plan §8・PR 5）。頼むのはアルバムを作った人、見る・状態を変えるのは管理者
    router.get('/social/album-print-orders', mw.authAdminApi, http(api.socialAlbumPrintOrders.browse));
    router.get('/social/album-print-orders/', mw.authAdminApi, http(api.socialAlbumPrintOrders.browse));
    router.post('/social/album-print-orders', mw.authAdminApi, http(api.socialAlbumPrintOrders.add));
    router.post('/social/album-print-orders/', mw.authAdminApi, http(api.socialAlbumPrintOrders.add));
    router.get('/social/album-print-orders/:id', mw.authAdminApi, http(api.socialAlbumPrintOrders.read));
    router.get('/social/album-print-orders/:id/', mw.authAdminApi, http(api.socialAlbumPrintOrders.read));
    router.put('/social/album-print-orders/:id', mw.authAdminApi, http(api.socialAlbumPrintOrders.edit));
    router.put('/social/album-print-orders/:id/', mw.authAdminApi, http(api.socialAlbumPrintOrders.edit));
    router.get('/social/album-print-orders/:id/pdf', mw.authAdminApi, http(api.socialAlbumPrintOrders.pdf));
    router.get('/social/album-print-orders/:id/pdf/', mw.authAdminApi, http(api.socialAlbumPrintOrders.pdf));

    // ## receipts（領収書。システム共通。1 行 = 1 枚）
    // 固定の語（confirm）は /:id より前に置く。
    // 図解動画の BGM（テナント共通）。front docs/planning/explainer-bgm-assets-plan.md
    router.get('/social/gallery/bgm', mw.authAdminApi, http(api.socialBgm.browse));
    router.get('/social/gallery/bgm/', mw.authAdminApi, http(api.socialBgm.browse));
    router.put('/social/gallery/bgm/:id', mw.authAdminApi, http(api.socialBgm.edit));
    router.put('/social/gallery/bgm/:id/', mw.authAdminApi, http(api.socialBgm.edit));
    router.del('/social/gallery/bgm/:id', mw.authAdminApi, http(api.socialBgm.destroy));
    router.del('/social/gallery/bgm/:id/', mw.authAdminApi, http(api.socialBgm.destroy));
    router.get('/social/receipts', mw.authAdminApi, http(api.socialReceipts.browse));
    router.get('/social/receipts/', mw.authAdminApi, http(api.socialReceipts.browse));
    router.post('/social/receipts', mw.authAdminApi, http(api.socialReceipts.add));
    router.post('/social/receipts/', mw.authAdminApi, http(api.socialReceipts.add));
    router.post('/social/receipts/:id/confirm', mw.authAdminApi, http(api.socialReceipts.confirm));
    // ひな型は固定の語（template）。/:id より前に置く（template を領収書の id として拾わない）
    router.get('/social/receipts/template', mw.authAdminApi, http(api.socialReceiptTemplate.read));
    router.get('/social/receipts/template/', mw.authAdminApi, http(api.socialReceiptTemplate.read));
    router.put('/social/receipts/template', mw.authAdminApi, http(api.socialReceiptTemplate.edit));
    router.put('/social/receipts/template/', mw.authAdminApi, http(api.socialReceiptTemplate.edit));
    router.del('/social/receipts/template', mw.authAdminApi, http(api.socialReceiptTemplate.destroy));
    router.del('/social/receipts/template/', mw.authAdminApi, http(api.socialReceiptTemplate.destroy));
    router.get('/social/receipts/:id', mw.authAdminApi, http(api.socialReceipts.read));
    router.get('/social/receipts/:id/', mw.authAdminApi, http(api.socialReceipts.read));
    router.put('/social/receipts/:id', mw.authAdminApi, http(api.socialReceipts.edit));
    router.put('/social/receipts/:id/', mw.authAdminApi, http(api.socialReceipts.edit));

    // ## social ai receipt jobs（領収書のまとめ読み。receipts-common-plan 10.14）
    // 固定の語（claim）は /:id より前に置く。
    router.get('/social/ai/receipt/jobs', mw.authAdminApi, http(api.socialAiReceiptJobs.browse));
    router.get('/social/ai/receipt/jobs/', mw.authAdminApi, http(api.socialAiReceiptJobs.browse));
    router.post('/social/ai/receipt/jobs', mw.authAdminApi, http(api.socialAiReceiptJobs.add));
    router.post('/social/ai/receipt/jobs/', mw.authAdminApi, http(api.socialAiReceiptJobs.add));
    router.post('/social/ai/receipt/jobs/claim', mw.authAdminApi, http(api.socialAiReceiptJobs.claim));
    router.post('/social/ai/receipt/jobs/claim/', mw.authAdminApi, http(api.socialAiReceiptJobs.claim));
    router.get('/social/ai/receipt/jobs/:id', mw.authAdminApi, http(api.socialAiReceiptJobs.read));
    router.get('/social/ai/receipt/jobs/:id/', mw.authAdminApi, http(api.socialAiReceiptJobs.read));
    router.put('/social/ai/receipt/jobs/:id', mw.authAdminApi, http(api.socialAiReceiptJobs.progress));
    router.put('/social/ai/receipt/jobs/:id/', mw.authAdminApi, http(api.socialAiReceiptJobs.progress));
    router.post('/social/ai/receipt/jobs/:id/complete', mw.authAdminApi, http(api.socialAiReceiptJobs.complete));
    router.post('/social/ai/receipt/jobs/:id/fail', mw.authAdminApi, http(api.socialAiReceiptJobs.fail));
    router.delete('/social/ai/receipt/jobs/:id', mw.authAdminApi, http(api.socialAiReceiptJobs.destroy));
    router.delete('/social/ai/receipt/jobs/:id/', mw.authAdminApi, http(api.socialAiReceiptJobs.destroy));

    // ## jichitai ledger（自治会の出納帳。確定した領収書の受け渡し。receipts-common-plan 10.16）
    // 固定の語（accounts）と一覧を /:id より前に置く。
    router.get('/jichitai/ledger/entries', mw.authAdminApi, http(api.jichitaiLedger.browse));
    router.get('/jichitai/ledger/entries/', mw.authAdminApi, http(api.jichitaiLedger.browse));
    router.post('/jichitai/ledger/entries', mw.authAdminApi, http(api.jichitaiLedger.add));
    router.post('/jichitai/ledger/entries/', mw.authAdminApi, http(api.jichitaiLedger.add));
    router.get('/jichitai/ledger/accounts', mw.authAdminApi, http(api.jichitaiLedger.accounts));
    router.post('/jichitai/ledger/accounts', mw.authAdminApi, http(api.jichitaiLedger.addAccount));
    router.post('/jichitai/ledger/accounts/', mw.authAdminApi, http(api.jichitaiLedger.addAccount));
    router.get('/jichitai/ledger/years', mw.authAdminApi, http(api.jichitaiLedger.years));
    router.get('/jichitai/ledger/years/', mw.authAdminApi, http(api.jichitaiLedger.years));
    router.post('/jichitai/ledger/years', mw.authAdminApi, http(api.jichitaiLedger.addYear));
    router.post('/jichitai/ledger/years/', mw.authAdminApi, http(api.jichitaiLedger.addYear));
    router.get('/jichitai/ledger/entries/:id', mw.authAdminApi, http(api.jichitaiLedger.read));
    router.get('/jichitai/ledger/entries/:id/', mw.authAdminApi, http(api.jichitaiLedger.read));

    // ## social ledger（出納帳（全テナント共通）。receipts-common-plan 10.17・段階 5d-1）
    // jichitai の出納帳と同じ中身。表だけ social_ledger_* を使う。
    // 固定の語（accounts）と一覧を /:id より前に置く。
    router.get('/social/ledger/entries', mw.authAdminApi, http(api.socialLedger.browse));
    router.get('/social/ledger/entries/', mw.authAdminApi, http(api.socialLedger.browse));
    router.post('/social/ledger/entries', mw.authAdminApi, http(api.socialLedger.add));
    router.post('/social/ledger/entries/', mw.authAdminApi, http(api.socialLedger.add));
    router.get('/social/ledger/accounts', mw.authAdminApi, http(api.socialLedger.accounts));
    router.get('/social/ledger/accounts/', mw.authAdminApi, http(api.socialLedger.accounts));
    router.post('/social/ledger/accounts', mw.authAdminApi, http(api.socialLedger.addAccount));
    router.post('/social/ledger/accounts/', mw.authAdminApi, http(api.socialLedger.addAccount));
    router.get('/social/ledger/years', mw.authAdminApi, http(api.socialLedger.years));
    router.get('/social/ledger/years/', mw.authAdminApi, http(api.socialLedger.years));
    router.post('/social/ledger/years', mw.authAdminApi, http(api.socialLedger.addYear));
    router.post('/social/ledger/years/', mw.authAdminApi, http(api.socialLedger.addYear));
    router.get('/social/ledger/entries/:id', mw.authAdminApi, http(api.socialLedger.read));
    router.get('/social/ledger/entries/:id/', mw.authAdminApi, http(api.socialLedger.read));

    // ## ai chats
    router.get('/social/ai/chats', mw.authAdminApi, http(api.socialAiChats.browse));
    router.get('/social/ai/chats/:id', mw.authAdminApi, http(api.socialAiChats.read));
    router.post('/social/ai/chats', mw.authAdminApi, http(api.socialAiChats.add));
    router.put('/social/ai/chats/:id', mw.authAdminApi, http(api.socialAiChats.edit));
    router.delete('/social/ai/chats/:id', mw.authAdminApi, http(api.socialAiChats.destroy));
    router.get('/social/ai/devices', mw.authAdminApi, http(api.socialAiDevices.browse));
    router.post('/social/ai/devices', mw.authAdminApi, http(api.socialAiDevices.add));
    router.put('/social/ai/devices/:id', mw.authAdminApi, http(api.socialAiDevices.edit));
    router.delete('/social/ai/devices/:id', mw.authAdminApi, http(api.socialAiDevices.destroy));
    router.get('/social/ai/sms-logs', mw.authAdminApi, http(api.socialAiSmsLogs.browse));
    router.post('/social/ai/sms-logs', mw.authAdminApi, http(api.socialAiSmsLogs.add));

    // ## ai usages
    router.get('/social/ai/usages', mw.authAdminApi, http(api.socialAiUsages.browse));
    router.get('/social/ai/usages/:id', mw.authAdminApi, http(api.socialAiUsages.read));

    // ## ai reminders
    router.get('/social/ai/reminders', mw.authAdminApi, http(api.socialAiReminders.browse));
    // 固定の語（dispatch）は /:id より前に置く。後ろだと id=dispatch の read になり 422 になる。
    router.get('/social/ai/reminders/dispatch', mw.authAdminApi, http(api.socialAiReminderDispatch.browse));
    router.get('/social/ai/reminders/:id', mw.authAdminApi, http(api.socialAiReminders.read));
    router.post('/social/ai/reminders', mw.authAdminApi, http(api.socialAiReminders.add));
    router.put('/social/ai/reminders/:id', mw.authAdminApi, http(api.socialAiReminders.edit));
    router.get('/social/ai/reminder-events', mw.authAdminApi, http(api.socialAiReminderEvents.browse));
    router.post('/social/ai/reminder-events', mw.authAdminApi, http(api.socialAiReminderEvents.add));
    router.get('/social/ai/user-phones', mw.authAdminApi, http(api.socialAiUserPhones.browse));
    router.post('/social/ai/user-phones', mw.authAdminApi, http(api.socialAiUserPhones.add));
    router.put('/social/ai/user-phones', mw.authAdminApi, http(api.socialAiUserPhones.edit));
    router.get('/social/ai/agent-settings', mw.authAdminApi, http(api.socialAiAgentSettings.browse));
    router.get('/social/ai/agent-settings/:id', mw.authAdminApi, http(api.socialAiAgentSettings.read));
    router.post('/social/ai/agent-settings', mw.authAdminApi, http(api.socialAiAgentSettings.add));
    router.put('/social/ai/agent-settings/:id', mw.authAdminApi, http(api.socialAiAgentSettings.edit));

    // ## ai media jobs
    router.get('/social/ai/media/jobs', mw.authAdminApi, http(api.socialAiMediaJobs.browse));
    router.get('/social/ai/media/jobs/:id', mw.authAdminApi, http(api.socialAiMediaJobs.read));
    router.post('/social/ai/media/jobs', mw.authAdminApi, http(api.socialAiMediaJobs.add));
    router.put('/social/ai/media/jobs/:id', mw.authAdminApi, http(api.socialAiMediaJobs.edit));
    router.post('/social/ai/media/jobs/:id/cancel', mw.authAdminApi, http(api.socialAiMediaJobs.cancel));
    router.post('/social/ai/media/jobs/:id/retry', mw.authAdminApi, http(api.socialAiMediaJobs.retry));
    router.post('/social/ai/media/jobs/claim', mw.authAdminApi, http(api.socialAiMediaJobs.claim));
    router.post('/social/ai/media/jobs/:id/progress', mw.authAdminApi, http(api.socialAiMediaJobs.progress));
    router.post('/social/ai/media/jobs/:id/complete', mw.authAdminApi, http(api.socialAiMediaJobs.complete));
    router.post('/social/ai/media/jobs/:id/fail', mw.authAdminApi, http(api.socialAiMediaJobs.fail));
    // ## social ai dzi jobs
    router.get('/social/ai/dzi/jobs', mw.authAdminApi, http(api.socialAiDziJobs.browse));
    router.get('/social/ai/dzi/jobs/:id/projects', mw.authAdminApi, http(api.socialAiDziJobs.listProjects));
    router.get('/social/ai/dzi/jobs/:id', mw.authAdminApi, http(api.socialAiDziJobs.read));
    router.post('/social/ai/dzi/jobs/:id/publish', mw.authAdminApi, http(api.socialAiDziJobs.publish));
    router.post('/social/ai/dzi/jobs/:id/unpublish', mw.authAdminApi, http(api.socialAiDziJobs.unpublish));
    router.post('/social/ai/dzi/jobs/:id/projects', mw.authAdminApi, http(api.socialAiDziJobs.linkProject));
    router.post('/social/ai/dzi/jobs/:id/unlink-project', mw.authAdminApi, http(api.socialAiDziJobs.unlinkProject));
    router.post('/social/ai/dzi/jobs', mw.authAdminApi, http(api.socialAiDziJobs.add));
    router.post('/social/ai/dzi/jobs/:id/cancel', mw.authAdminApi, http(api.socialAiDziJobs.cancel));
    router.post('/social/ai/dzi/jobs/claim', mw.authAdminApi, http(api.socialAiDziJobs.claim));
    router.post('/social/ai/dzi/jobs/:id/progress', mw.authAdminApi, http(api.socialAiDziJobs.progress));
    router.post('/social/ai/dzi/jobs/:id/complete', mw.authAdminApi, http(api.socialAiDziJobs.complete));
    router.post('/social/ai/dzi/jobs/:id/fail', mw.authAdminApi, http(api.socialAiDziJobs.fail));
    router.del('/social/ai/dzi/jobs/:id', mw.authAdminApi, http(api.socialAiDziJobs.destroy));
    // ## social ai chart jobs
    router.get('/social/ai/chart/jobs', mw.authAdminApi, http(api.socialAiChartJobs.browse));
    router.get('/social/ai/chart/jobs/:id', mw.authAdminApi, http(api.socialAiChartJobs.read));
    router.post('/social/ai/chart/jobs', mw.authAdminApi, http(api.socialAiChartJobs.add));
    router.post('/social/ai/chart/jobs/:id/cancel', mw.authAdminApi, http(api.socialAiChartJobs.cancel));
    router.post('/social/ai/chart/jobs/claim', mw.authAdminApi, http(api.socialAiChartJobs.claim));
    // 家族ページの初期化（家族と既定projectの自動作成。docs の bootstrap 設計）
    router.post('/social/family/bootstrap', mw.authAdminApi, http(api.socialFamily.bootstrap));
    router.post('/social/ai/chart/jobs/:id/progress', mw.authAdminApi, http(api.socialAiChartJobs.progress));
    router.post('/social/ai/chart/jobs/:id/complete', mw.authAdminApi, http(api.socialAiChartJobs.complete));
    router.post('/social/ai/chart/jobs/:id/fail', mw.authAdminApi, http(api.socialAiChartJobs.fail));
    router.post('/social/ai/chart/jobs/:id/link-assets', mw.authAdminApi, http(api.socialAiChartJobs.linkAssets));
    router.post('/social/ai/chart/jobs/:id/rerun', mw.authAdminApi, http(api.socialAiChartJobs.rerun));
    router.del('/social/ai/chart/jobs/:id', mw.authAdminApi, http(api.socialAiChartJobs.destroy));
    // ## social ai content bundle jobs
    router.get('/social/ai/content-bundle/jobs', mw.authAdminApi, http(api.socialAiContentBundleJobs.browse));
    router.get('/social/ai/content-bundle/jobs/:id', mw.authAdminApi, http(api.socialAiContentBundleJobs.read));
    router.post('/social/ai/content-bundle/jobs', mw.authAdminApi, http(api.socialAiContentBundleJobs.add));
    router.post('/social/ai/content-bundle/jobs/claim', mw.authAdminApi, http(api.socialAiContentBundleJobs.claim));
    router.post('/social/ai/content-bundle/jobs/:id/progress', mw.authAdminApi, http(api.socialAiContentBundleJobs.progress));
    router.post('/social/ai/content-bundle/jobs/:id/complete', mw.authAdminApi, http(api.socialAiContentBundleJobs.complete));
    router.post('/social/ai/content-bundle/jobs/:id/fail', mw.authAdminApi, http(api.socialAiContentBundleJobs.fail));
    router.post('/social/ai/content-bundle/jobs/:id/link-assets', mw.authAdminApi, http(api.socialAiContentBundleJobs.linkAssets));
    router.post('/social/ai/content-bundle/jobs/:id/cancel', mw.authAdminApi, http(api.socialAiContentBundleJobs.cancel));
    // ## social ai news jobs (News Agent family — separate from chart)
    router.get('/social/ai/news/jobs', mw.authAdminApi, http(api.socialAiNewsJobs.browse));
    router.get('/social/ai/news/jobs/:id', mw.authAdminApi, http(api.socialAiNewsJobs.read));
    router.post('/social/ai/news/jobs', mw.authAdminApi, http(api.socialAiNewsJobs.add));
    router.post('/social/ai/news/jobs/claim', mw.authAdminApi, http(api.socialAiNewsJobs.claim));
    router.post('/social/ai/news/jobs/:id/progress', mw.authAdminApi, http(api.socialAiNewsJobs.progress));
    router.post('/social/ai/news/jobs/:id/complete', mw.authAdminApi, http(api.socialAiNewsJobs.complete));
    router.post('/social/ai/news/jobs/:id/fail', mw.authAdminApi, http(api.socialAiNewsJobs.fail));
    router.post('/social/ai/news/jobs/:id/link-assets', mw.authAdminApi, http(api.socialAiNewsJobs.linkAssets));
    router.post('/social/ai/news/jobs/:id/cancel', mw.authAdminApi, http(api.socialAiNewsJobs.cancel));
    router.del('/social/ai/news/jobs/:id', mw.authAdminApi, http(api.socialAiNewsJobs.destroy));

    // Video family (front repo docs/planning/video-job-runner-plan.md). Same shape
    // as news: claim / progress / complete / fail / link-assets are for the worker
    // integration only. Literal paths (claim, consents) come before `:id`.
    router.get('/social/ai/video/jobs', mw.authAdminApi, http(api.socialAiVideoJobs.browse));
    router.post('/social/ai/video/jobs', mw.authAdminApi, http(api.socialAiVideoJobs.add));
    router.post('/social/ai/video/jobs/claim', mw.authAdminApi, http(api.socialAiVideoJobs.claim));
    router.get('/social/ai/video/budget', mw.authAdminApi, http(api.socialAiVideoJobs.budget));
    router.get('/social/ai/video/consents', mw.authAdminApi, http(api.socialAiAvatarConsents.browse));
    router.post('/social/ai/video/consents', mw.authAdminApi, http(api.socialAiAvatarConsents.add));
    router.get('/social/ai/video/consents/:id', mw.authAdminApi, http(api.socialAiAvatarConsents.read));
    router.post('/social/ai/video/consents/:id/revoke', mw.authAdminApi, http(api.socialAiAvatarConsents.revoke));
    router.get('/social/ai/video/jobs/:id', mw.authAdminApi, http(api.socialAiVideoJobs.read));
    router.post('/social/ai/video/jobs/:id/progress', mw.authAdminApi, http(api.socialAiVideoJobs.progress));
    router.post('/social/ai/video/jobs/:id/complete', mw.authAdminApi, http(api.socialAiVideoJobs.complete));
    router.post('/social/ai/video/jobs/:id/fail', mw.authAdminApi, http(api.socialAiVideoJobs.fail));
    router.post('/social/ai/video/jobs/:id/link-assets', mw.authAdminApi, http(api.socialAiVideoJobs.linkAssets));
    router.post('/social/ai/video/jobs/:id/input-assets', mw.authAdminApi, http(api.socialAiVideoJobs.inputAssets));
    router.post('/social/ai/video/jobs/:id/reserve-cost', mw.authAdminApi, http(api.socialAiVideoJobs.reserveCost));
    router.post('/social/ai/video/jobs/:id/cancel', mw.authAdminApi, http(api.socialAiVideoJobs.cancel));
    router.del('/social/ai/video/jobs/:id', mw.authAdminApi, http(api.socialAiVideoJobs.destroy));
    // Staff read (NewsAgent / desk), drafts included. Kept outside
    // `/broadcast-selections/:id` so "staff" can never be read as a Post id.
    router.get('/social/ai/news/staff/broadcast-selections', mw.authAdminApi, http(api.socialAiNewsBroadcastSelections.staffBrowse));
    router.get('/social/ai/news/broadcast-selections', mw.publicAdminApi, http(api.socialAiNewsBroadcastSelections.browse));
    router.get('/social/ai/news/broadcast-selections/:id', mw.publicAdminApi, http(api.socialAiNewsBroadcastSelections.read));
    router.post('/social/ai/news/broadcast-selections', mw.authAdminApi, http(api.socialAiNewsBroadcastSelections.select));
    // ## social ai news avatar profiles
    router.get('/social/ai/news/avatar-profiles', mw.authAdminApi, http(api.socialAiAvatarProfiles.browse));
    router.get('/social/ai/news/avatar-profiles/:id', mw.authAdminApi, http(api.socialAiAvatarProfiles.read));
    router.post('/social/ai/news/avatar-profiles', mw.authAdminApi, http(api.socialAiAvatarProfiles.add));
    router.put('/social/ai/news/avatar-profiles/:id', mw.authAdminApi, http(api.socialAiAvatarProfiles.edit));
    router.post('/social/ai/news/avatar-profiles/:id/versions', mw.authAdminApi, http(api.socialAiAvatarProfiles.addVersion));
    router.post('/social/ai/news/avatar-profiles/:id/versions/:version/activate', mw.authAdminApi, http(api.socialAiAvatarProfiles.activateVersion));
    // ## social ai chart projects (generic work container, P1 — chart-scoped jobs hang off the general project path)
    router.get('/social/ai/projects', mw.authAdminApi, http(api.socialAiProjects.browse));
    router.post('/social/ai/projects', mw.authAdminApi, http(api.socialAiProjects.add));
    router.get('/social/ai/projects/:id/members/staff', mw.authAdminApi, http(api.socialAiProjectMembers.staff));
    router.get('/social/ai/projects/:id/members', mw.authAdminApi, http(api.socialAiProjectMembers.browse));
    router.post('/social/ai/projects/:id/members', mw.authAdminApi, http(api.socialAiProjectMembers.add));
    router.del('/social/ai/project-members/:id', mw.authAdminApi, http(api.socialAiProjectMembers.destroy));
    router.get('/social/ai/projects/:id/dzi-jobs', mw.authAdminApi, http(api.socialAiDziJobs.listByProject));
    router.get('/social/ai/projects/:id/links', mw.authAdminApi, http(api.socialAiProjectLinks.browse));
    router.post('/social/ai/projects/:id/links', mw.authAdminApi, http(api.socialAiProjectLinks.add));
    router.get('/social/ai/projects/:id', mw.authAdminApi, http(api.socialAiProjects.read));
    router.put('/social/ai/projects/:id', mw.authAdminApi, http(api.socialAiProjects.edit));
    router.del('/social/ai/projects/:id', mw.authAdminApi, http(api.socialAiProjects.destroy));
    // Clear a project's job media (S3 space) — keeps job rows, marks them cleared.
    router.post('/social/ai/projects/:id/clear-artifacts', mw.authAdminApi, http(api.socialAiProjects.clearArtifacts));
    router.post('/social/ai/projects/:id/clear-artifacts/', mw.authAdminApi, http(api.socialAiProjects.clearArtifacts));
    // Project link destroy — operates on link id directly (not nested under project/:id).
    router.del('/social/ai/project-links/:id', mw.authAdminApi, http(api.socialAiProjectLinks.destroy));
    // Resource links browse — find all project links for a given resource (post/stackpage/gallery).
    router.get('/social/ai/resource-links', mw.authAdminApi, http(api.socialAiResourceLinks.browse));

    // ## estate admin routes
    router.get('/estate/properties', mw.authAdminApi, http(api.estateProperties.browse));
    router.get('/estate/properties/:id', mw.authAdminApi, http(api.estateProperties.read));
    router.post('/estate/properties', mw.authAdminApi, http(api.estateProperties.add));
    router.put('/estate/properties/:id', mw.authAdminApi, http(api.estateProperties.edit));
    router.del('/estate/properties/:id', mw.authAdminApi, http(api.estateProperties.destroy));

    router.get('/estate/properties/:propertyId/posts', mw.authAdminApi, http(api.estatePropertyPosts.browse));
    router.post('/estate/properties/:propertyId/posts', mw.authAdminApi, http(api.estatePropertyPosts.add));
    router.del('/estate/properties/:propertyId/posts/:id', mw.authAdminApi, http(api.estatePropertyPosts.destroy));

    router.get('/estate/properties/:propertyId/tags', mw.authAdminApi, http(api.estatePropertyTags.browse));
    router.post('/estate/properties/:propertyId/tags', mw.authAdminApi, http(api.estatePropertyTags.add));
    router.del('/estate/properties/:propertyId/tags/:id', mw.authAdminApi, http(api.estatePropertyTags.destroy));

    router.get('/estate/properties/:propertyId/media', mw.authAdminApi, http(api.estatePropertyMedia.browse));
    router.post('/estate/properties/:propertyId/media', mw.authAdminApi, http(api.estatePropertyMedia.add));
    router.put('/estate/properties/:propertyId/media/:id', mw.authAdminApi, http(api.estatePropertyMedia.edit));
    router.del('/estate/properties/:propertyId/media/:id', mw.authAdminApi, http(api.estatePropertyMedia.destroy));

    router.get('/estate/properties/:propertyId/staff', mw.authAdminApi, http(api.estatePropertyStaff.browse));
    router.post('/estate/properties/:propertyId/staff', mw.authAdminApi, http(api.estatePropertyStaff.add));
    router.del('/estate/properties/:propertyId/staff/:id', mw.authAdminApi, http(api.estatePropertyStaff.destroy));

    router.get('/estate/inquiries', mw.authAdminApi, http(api.estateInquiries.browse));
    router.get('/estate/inquiries/:id', mw.authAdminApi, http(api.estateInquiries.read));
    router.put('/estate/inquiries/:id', mw.authAdminApi, http(api.estateInquiries.edit));
    router.del('/estate/inquiries/:id', mw.authAdminApi, http(api.estateInquiries.destroy));

    router.get('/estate/settings', mw.authAdminApi, http(api.estateSettings.browse));
    router.get('/estate/settings/:key', mw.authAdminApi, http(api.estateSettings.read));
    router.put('/estate/settings/:key', mw.authAdminApi, http(api.estateSettings.edit));

    router.get('/estate/dictionary', mw.authAdminApi, http(api.estateDictionaryTerms.browse));
    router.get('/estate/dictionary/:id', mw.authAdminApi, http(api.estateDictionaryTerms.read));
    router.post('/estate/dictionary', mw.authAdminApi, http(api.estateDictionaryTerms.add));
    router.put('/estate/dictionary/:id', mw.authAdminApi, http(api.estateDictionaryTerms.edit));
    router.del('/estate/dictionary/:id', mw.authAdminApi, http(api.estateDictionaryTerms.destroy));

    router.get('/estate/property-translations', mw.authAdminApi, http(api.estatePropertyTranslations.browse));
    router.get('/estate/property-translations/:id', mw.authAdminApi, http(api.estatePropertyTranslations.read));
    router.post('/estate/property-translations', mw.authAdminApi, http(api.estatePropertyTranslations.add));
    router.put('/estate/property-translations/:id', mw.authAdminApi, http(api.estatePropertyTranslations.edit));
    router.del('/estate/property-translations/:id', mw.authAdminApi, http(api.estatePropertyTranslations.destroy));

    return router;
};

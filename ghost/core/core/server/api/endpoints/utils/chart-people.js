// Shared by the project gallery listing and the album PDF job's content (print).
// The chart person an image shows (photo album name plates; project listing
// only). The chart job's junction row keeps person_name (the worker names a
// portrait after the person) and caption (the person's 肩書・メモ from the chart
// CSV, set by the worker). Only output rows with a person name. Which link:
// 1. the link of the job the row belongs to now (sma.chart_job_id; H1 moves it
//    to the job that published last), 2. else the newest (created_at, id desc).
// Deleting the job deletes its links (cascade), so the name becomes null; an
// album keeps the name it copied into its content when it was opened/saved.
// Only the name and the note are returned, never the job.
const loadChartPeople = async (knex, rows) => {
    const people = new Map();
    const jobOf = new Map(rows.filter(row => row.chart_job_id).map(row => [String(row.id), String(row.chart_job_id)]));
    if (!jobOf.size) {
        return people;
    }
    const links = await knex('social_ai_chart_job_media')
        .whereIn('media_id', [...jobOf.keys()])
        .andWhere('role', 'output')
        .whereNotNull('person_name')
        .select('id', 'chart_job_id', 'media_id', 'person_name', 'caption', 'created_at')
        // Same created_at (one publish links in one go): the larger id wins, so the pick is stable
        .orderBy([{column: 'created_at', order: 'desc'}, {column: 'id', order: 'desc'}]);
    links.forEach((link) => {
        const id = String(link.media_id);
        const name = String(link.person_name || '').trim();
        if (!name) {
            return;
        }
        const own = String(link.chart_job_id || '') === jobOf.get(id);
        const current = people.get(id);
        if (!current || (own && !current.own)) {
            people.set(id, {name, note: String(link.caption || '').trim() || null, own});
        }
    });
    return people;
};

module.exports = {loadChartPeople};

module.exports = function (data) {
    const {mentions} = data;
    // Create a list of new mentions with a link to the source
    const mentionsList = mentions.map((mention) => {
        return `- ${mention.sourceSiteTitle} (${mention.sourceUrl})`;
    }).join('\n');

    // Be careful when you indent the email, because whitespaces are visible in emails!
    return `
${data.t('You have been mentioned recently. Here\'s where:')}

${mentionsList}

---

${data.t('Sent to {{email}} from {{domain}}.', {email: data.toEmail, domain: data.siteDomain})}
${data.t('If you would no longer like to receive these notifications you can adjust your settings at {{url}}.', {url: data.staffUrl})}
    `;
};

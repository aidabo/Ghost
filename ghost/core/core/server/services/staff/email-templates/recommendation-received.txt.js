module.exports = function (data) {
    const {recommendation} = data;

    // Be careful when you indent the email, because whitespaces are visible in emails!
    return `
${data.t('You have been recommended by {{title}}.', {title: recommendation.title || recommendation.url})}

---

${data.t('Sent to {{email}} from {{domain}}.', {email: data.toEmail, domain: data.siteDomain})}
${data.t('If you would no longer like to receive these notifications you can adjust your settings at {{url}}.', {url: data.staffUrl})}
    `;
};

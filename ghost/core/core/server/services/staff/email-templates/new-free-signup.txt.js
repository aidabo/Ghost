module.exports = function (data) {
    // Be careful when you indent the email, because whitespaces are visible in emails!
    return `
${data.t('Congratulations!')}

${data.t('You have a new free member: {{name}}', {name: `"${data.memberData.name}"`})}

---

${data.t('Sent to {{email}} from {{domain}}.', {email: data.toEmail, domain: data.siteDomain})}
${data.t('If you would no longer like to receive these notifications you can adjust your settings at {{url}}.', {url: data.staffUrl})}
    `;
};

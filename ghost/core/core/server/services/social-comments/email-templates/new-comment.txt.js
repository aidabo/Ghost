module.exports = function (data) {
    // Be careful when you indent the email, because whitespaces are visible in emails!
    return `
${data.t('Hey there,')}

${data.t('Someone just posted a comment on your post: {{title}}', {title: `"${data.postTitle}"`})}

${data.postUrl}#ghost-comments

---

${data.t('Sent to {{email}} from {{domain}}.', {email: data.toEmail, domain: data.siteDomain})}
${data.t('You can manage your notification preferences at {{url}}.', {url: data.staffUrl})}
    `;
};

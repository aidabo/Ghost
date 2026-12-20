module.exports = function (data) {
    // Be careful when you indent the email, because whitespaces are visible in emails!
    return `${data.t('Hey there,')}

${data.t('Someone just replied to your comment on: {{title}}', {title: `"${data.postTitle}"`})}

${data.postUrl}#ghost-comments

---

${data.t('Sent to {{email}} from {{domain}}.', {email: data.toEmail, domain: data.siteDomain})}
${data.t('You can unsubscribe from these notifications at {{url}}.', {url: data.profileUrl})}`;
};

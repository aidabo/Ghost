module.exports = function (data) {
    // Be careful when you indent the email, because whitespaces are visible in emails!
    return `${data.t('Hey there,')}

${data.t('{{reporter}} has reported the comment below on {{title}}. This comment will remain visible until you choose to remove it, which can be done directly on the post.', {reporter: data.reporter, title: data.postTitle})}

${data.memberName} (${data.memberEmail}):
${data.commentText}

${data.postUrl}#ghost-comments

---

${data.t('Sent to {{email}} from {{domain}}.', {email: data.toEmail, domain: data.siteDomain})}
${data.t('You can manage your notification preferences at {{url}}.', {url: data.staffUrl})}`;
};

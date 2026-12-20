module.exports = function (data) {
    // Be careful when you indent the email, because whitespaces are visible in emails!
    return `
${data.t('Cha-ching!')}

${data.t('You received a one-time payment of {{amount}} from {{name}}.', {amount: data.donation.amount, name: data.donation.name})}

${data.t('Message: {{message}}', {message: data.donation.donationMessage ? data.donation.donationMessage : data.t('No message provided')})}

---

${data.t('Sent to {{email}} from {{domain}}.', {email: data.toEmail, domain: data.siteDomain})}
${data.t('If you would no longer like to receive these notifications you can adjust your settings at {{url}}.', {url: data.staffUrl})}
    `;
};

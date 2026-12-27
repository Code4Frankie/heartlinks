export function createMailer(config) {
  return async (to, code, purpose = 'verify') => {
    const ending = 'It expires in 10 minutes. If you did not ask for it, ignore this email.';
    const [subject, text] = {
      verify: ['Your HeartLink code', `Your code is ${code}. ${ending}`],
      reset: ['Reset your HeartLink password', `Your password reset code is ${code}. ${ending}`],
      invite: ['Your HeartLink invite', `You are invited to join HeartLink. Your invite code is ${code}. If you did not ask for it, ignore this email.`],
    }[purpose];
    // Printing the code is for local development only; production requires a Resend key.
    if (!config.resendKey) return console.log(`DEV ONLY code: ${code}`);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: config.emailFrom, to, subject, text }),
    });
    if (!res.ok) throw new Error(`Email failed with status ${res.status}`);
  };
}

export function createMailer(config) {
  return async (to, code) => {
    // Printing the code is for local development only; production requires a Resend key.
    if (!config.resendKey) return console.log(`DEV ONLY code: ${code}`);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: config.emailFrom, to, subject: 'Your HeartLink code', text: `Your code is ${code}. It expires in 10 minutes.` }),
    });
    if (!res.ok) throw new Error(`Email failed with status ${res.status}`);
  };
}

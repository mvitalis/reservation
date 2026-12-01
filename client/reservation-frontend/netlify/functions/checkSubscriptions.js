import handler from '../../../../api/checkSubscriptions.js';

export default async function netlifyScheduledHandler() {
  const req = {
    headers: {
      authorization: `Bearer ${process.env.CRON_SECRET}`,
    },
  };

  let statusCode = 200;
  let responseBody = null;

  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      responseBody = payload;
      return payload;
    },
  };

  await handler(req, res);
  console.log('Scheduled checkSubscriptions result:', statusCode, responseBody);
}
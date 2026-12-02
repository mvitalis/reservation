import handler from '../../../../api/mailer.js';

export const config = {
  path: ['/api/mailer', '/api/_handlers/send-subscription-receipt', '/api/_handlers/sendVerification'],
};

export default async function netlifyMailerHandler(req) {
  let parsedBody = {};
  if (req.body) {
    try {
      parsedBody = await req.json();
    } catch {
      parsedBody = {};
    }
  }

  const headersObj = Object.fromEntries(req.headers.entries());

  const mockReq = {
    method: req.method,
    url: req.url || headersObj['x-nf-original-url'] || '',
    body: parsedBody,
    headers: headersObj,
  };

  let statusCode = 200;
  let responseBody = {};

  const mockRes = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      responseBody = payload;
      return payload;
    },
  };

  await handler(mockReq, mockRes);

  return new Response(JSON.stringify(responseBody), {
    status: statusCode,
    headers: { 'Content-Type': 'application/json' },
  });
}
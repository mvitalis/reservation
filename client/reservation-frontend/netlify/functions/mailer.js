import handler from '../../../../api/mailer.js';

export const config = {
  path: ['/api/mailer'],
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

  const mockReq = {
    method: req.method,
    body: parsedBody,
    headers: Object.fromEntries(req.headers.entries()),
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
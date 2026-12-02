import handler from '../../../../api/auth/request-password-reset.js';

export const config = {
  path: '/api/auth/request-password-reset',
};

export default async function netlifyRequestPasswordResetHandler(req) {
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
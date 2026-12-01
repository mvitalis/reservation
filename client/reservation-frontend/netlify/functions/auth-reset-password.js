import handler from '../../../../api/auth/reset-password.js';

export const config = {
  path: '/api/auth/reset-password',
};

export default async function netlifyResetPasswordHandler(req) {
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
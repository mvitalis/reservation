import handler from '../../../../api/checkSubscriptions.js';

export const config = {
  schedule: '0 8 * * *',
};

export default async function netlifyCheckSubscriptionsHandler(req) {
  let parsedBody = {};
  if (req && req.body) {
    try {
      parsedBody = await req.json();
    } catch {
      parsedBody = {};
    }
  }

  const headersObj =
    req && req.headers && typeof req.headers.entries === 'function'
      ? Object.fromEntries(req.headers.entries())
      : {};

  const mockReq = {
    method: req?.method || 'POST',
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
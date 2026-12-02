import baseMailerHandler from '../../../../api/mailer.js';
import subscriptionReceiptHandler from '../../../../api/_handlers/send-subscription-receipt.js';
import verificationHandler from '../../../../api/_handlers/sendVerification.ts';

export const config = {
  path: ['/api/mailer', '/api/_handlers/send-subscription-receipt', '/api/_handlers/sendVerification'],
};

async function runExpressStyleHandler(fn, req) {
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
    send(payload) {
      responseBody = payload;
      return payload;
    },
  };

  await fn(mockReq, mockRes);

  return new Response(JSON.stringify(responseBody), {
    status: statusCode,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default async function netlifyMailerHandler(req) {
  const urlLower = (req.url || '').toLowerCase();

  if (urlLower.includes('sendverification')) {
    return runExpressStyleHandler(verificationHandler, req);
  }

  if (urlLower.includes('send-subscription-receipt')) {
    return runExpressStyleHandler(subscriptionReceiptHandler, req);
  }

  let bodyCopy = {};
  if (req.body) {
    try {
      bodyCopy = await req.clone().json();
    } catch {
      bodyCopy = {};
    }
  }

  if (bodyCopy?.action === 'verification' || bodyCopy?.verificationUrl) {
    return runExpressStyleHandler(verificationHandler, req);
  }

  if (bodyCopy?.action === 'subscription-receipt' || (bodyCopy?.planName && bodyCopy?.toEmail)) {
    return runExpressStyleHandler(subscriptionReceiptHandler, req);
  }

  return runExpressStyleHandler(baseMailerHandler, req);
}
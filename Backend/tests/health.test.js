import request from 'supertest';
import app from '../src/app.js';

describe('OpsFlow Backend Health & Foundation Test Suite', () => {
  describe('GET /api/health', () => {
    test('returns HTTP 200 with expected JSON payload', async () => {
      const res = await request(app)
        .get('/api/health')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('message', 'OpsFlow API is running');
      expect(res.body).toHaveProperty('timestamp');
    });

    test('returns a valid ISO 8601 timestamp', async () => {
      const res = await request(app).get('/api/health').expect(200);

      const timestamp = res.body.timestamp;
      expect(typeof timestamp).toBe('string');
      const parsedDate = new Date(timestamp);
      expect(parsedDate.toISOString()).toBe(timestamp);
      expect(Number.isNaN(parsedDate.getTime())).toBe(false);
    });
  });

  describe('Route Handling & 404 Responses', () => {
    test('returns JSON 404 for unknown GET endpoint', async () => {
      const res = await request(app)
        .get('/api/non-existent-route')
        .expect('Content-Type', /json/)
        .expect(404);

      expect(res.body).toHaveProperty('success', false);
      expect(res.body.message).toContain('Resource not found');
      expect(res.body.message).toContain('/api/non-existent-route');
    });

    test('returns JSON 404 for unknown POST endpoint', async () => {
      const res = await request(app)
        .post('/api/unknown')
        .send({ dummy: 'data' })
        .expect('Content-Type', /json/)
        .expect(404);

      expect(res.body).toHaveProperty('success', false);
      expect(res.body.message).toContain('Resource not found: POST /api/unknown');
    });
  });

  describe('Security Headers (Helmet)', () => {
    test('includes essential security headers', async () => {
      const res = await request(app).get('/api/health');

      // Helmet default security headers
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-dns-prefetch-control']).toBe('off');
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(res.headers['strict-transport-security']).toBeDefined();
    });
  });

  describe('CORS Origin Controls', () => {
    test('allows configured FRONTEND_URL origin with credentials (http://localhost:3000)', async () => {
      const res = await request(app)
        .get('/api/health')
        .set('Origin', 'http://localhost:3000');

      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    test('does not permit unauthorized origins (such as http://localhost:5173 or external sites)', async () => {
      const res5173 = await request(app)
        .get('/api/health')
        .set('Origin', 'http://localhost:5173');

      expect(res5173.headers['access-control-allow-origin']).toBeUndefined();

      const resExternal = await request(app)
        .get('/api/health')
        .set('Origin', 'http://malicious-site.example.com');

      expect(resExternal.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('Malformed JSON Request Handling', () => {
    test('handles invalid JSON payload gracefully with 400 Bad Request', async () => {
      const res = await request(app)
        .post('/api/health')
        .set('Content-Type', 'application/json')
        .send('{"invalidJson": unquotedValue}')
        .expect(400);

      expect(res.body).toHaveProperty('success', false);
      expect(res.body).toHaveProperty(
        'message',
        'Malformed JSON payload in request body'
      );
    });
  });
});

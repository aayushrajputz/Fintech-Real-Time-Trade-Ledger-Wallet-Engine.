import http from 'k6/http';
import { check, sleep } from 'k6';

// Multi-stage benchmark configuration
export const options = {
    stages: [
        { duration: '5s', target: 50 },   // Warm-up to 50 concurrent VUs
        { duration: '15s', target: 200 }, // Ramp-up to 200 concurrent VUs
        { duration: '10s', target: 500 }, // Peak stress at 500 concurrent VUs
        { duration: '5s', target: 0 },    // Graceful ramp-down
    ],
    thresholds: {
        http_req_failed: ['rate<0.05'],      // HTTP errors should be less than 5%
        http_req_duration: ['p(95)<500'],    // 95% of requests should complete within 500ms
    },
};

// Target endpoint - direct Finflow API Gateway
const BASE_URL = __ENV.TARGET_URL || 'http://localhost:3000';
const JWT_TOKEN = __ENV.AUTH_TOKEN;
if (!JWT_TOKEN) {
    throw new Error('AUTH_TOKEN env var is required (run: k6 run -e AUTH_TOKEN=<jwt> load-test.js)');
}

export default function () {
    const url = `${BASE_URL}/api/v1/order/place`;

    // Alternate between BUY and SELL to exercise both fiat and asset locking
    const sides = ['BUY', 'SELL'];
    const randomSide = sides[Math.floor(Math.random() * sides.length)];

    const payload = JSON.stringify({
        symbol: 'BTC_USDT',
        type: 'LIMIT',
        side: randomSide,
        quantity: 0.001,
        price: 50000,
    });

    const params = {
        headers: {
            'Content-Type': 'application/json',
            // Unique idempotency key per VU iteration to test true distinct transaction throughput
            'X-Idempotency-Key': `k6-vu-${__VU}-iter-${__ITER}-${Date.now()}-${Math.random()}`,
            'Authorization': `Bearer ${JWT_TOKEN}`,
        },
    };

    const res = http.post(url, payload, params);

    const passed = check(res, {
        'status is 200 or 201 or 202': (r) => r.status === 200 || r.status === 201 || r.status === 202,
    });

    if (!passed) {
        console.log(`[VU ${__VU}] Failed with status ${res.status}: ${res.body}`);
    }

    // Realistic burst pacing (10ms pause)
    sleep(0.01);
}

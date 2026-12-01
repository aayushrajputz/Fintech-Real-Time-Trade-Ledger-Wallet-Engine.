import http from 'k6/http';
import { check, sleep } from 'k6';

// Multi-stage benchmark for AI Streaming Gateway
// AI calls involve external LLM inference, so concurrency stages are calibrated
// to realistically stress-test SSE connection pools and rate limit boundaries.
export const options = {
    stages: [
        { duration: '5s', target: 3 },   // Warm-up: 3 concurrent users
        { duration: '15s', target: 10 }, // Sustained load: 10 concurrent streaming sessions
        { duration: '10s', target: 20 }, // Stress peak: 20 concurrent AI requests
        { duration: '5s', target: 0 },   // Graceful ramp-down
    ],
    thresholds: {
        http_req_failed: ['rate<0.20'],     // Allow up to 20% failure if upstream LLM enforces RPM limits
        http_req_duration: ['p(90)<12000'], // 90% of full streaming cycles should finish under 12s
    },
};

const BASE_URL = __ENV.TARGET_URL || 'http://localhost:3000';
const JWT_TOKEN = __ENV.AUTH_TOKEN || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiJsb2FkLXRlc3QtYmVuY2htYXJrLXVzZXIiLCJlbWFpbCI6ImJlbmNobWFya0BmaW5mbG93LmludGVybmFsIiwibmFtZSI6IkxvYWQgVGVzdCBSdW5uZXIiLCJpYXQiOjE3OTU5Mzk0MjYsImV4cCI6MTc5NjU0NDIyNn0.V3LyzfT23mTGSfbb3yxWmptqfTCLD3lw2-ahenkO5rc';

const TEST_PROMPTS = [
    "What is my current wallet balance?",
    "Can you check my balance and recent transactions?",
    "Explain the difference between a LIMIT order and a MARKET order in simple terms.",
    "Give me a quick 1-sentence risk summary for trading Bitcoin."
];

export default function () {
    const url = `${BASE_URL}/api/v1/ai/stream`;
    const prompt = TEST_PROMPTS[Math.floor(Math.random() * TEST_PROMPTS.length)];

    const payload = JSON.stringify({
        prompt: prompt,
        threadId: `load-vu-${__VU}-${__ITER}`
    });

    const params = {
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${JWT_TOKEN}`,
            'Accept': 'text/event-stream'
        },
        timeout: '25s'
    };

    const res = http.post(url, payload, params);

    const passed = check(res, {
        'status is 200': (r) => r.status === 200,
        'SSE content-type': (r) => r.headers['Content-Type'] && r.headers['Content-Type'].includes('text/event-stream'),
        'received streamed chunks': (r) => r.body && (r.body.includes('event:') || r.body.includes('data:')),
    });

    if (!passed) {
        if (res.status === 429) {
            console.log(`[VU ${__VU}] Upstream LLM Rate Limit Hit (429 Too Many Requests)`);
        } else {
            console.log(`[VU ${__VU}] Failed: status=${res.status}, body=${res.body ? res.body.substring(0, 100) : 'none'}`);
        }
    }

    // Pacing between prompt turns
    sleep(1);
}

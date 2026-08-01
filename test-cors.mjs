import puppeteer from 'puppeteer';

(async () => {
  console.log("Launching Puppeteer...");
  const browser = await puppeteer.launch();
  const page = await browser.newPage();
  
  // Log browser console
  page.on('console', msg => console.log('[Browser Console]', msg.type().toUpperCase(), msg.text()));
  
  // Log network events for our specific requests
  page.on('request', req => {
    if (req.url().includes('generativelanguage')) {
      console.log(`[Network Request] ${req.method()} ${req.url()}`);
      console.log(`[Network Request Headers]`, JSON.stringify(req.headers(), null, 2));
    }
  });
  
  page.on('response', res => {
    if (res.url().includes('generativelanguage')) {
      console.log(`[Network Response] ${res.status()} ${res.url()}`);
      console.log(`[Network Response Headers]`, JSON.stringify(res.headers(), null, 2));
    }
  });

  page.on('requestfailed', req => {
    if (req.url().includes('generativelanguage')) {
      console.log(`[Network Failed] ${req.method()} ${req.url()} - Error: ${req.failure()?.errorText}`);
    }
  });
  
  await page.goto('http://example.com');
  
  console.log("\n--- TEST 1: API Key as Query Parameter ---");
  const result1 = await page.evaluate(async () => {
    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-lite-001:generateContent?key=FAKE_KEY_QUERY', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: "Hello" }] }]
        })
      });
      return { type: 'success', status: response.status };
    } catch (e) {
      return { type: 'error', message: e.message, name: e.name };
    }
  });
  console.log("Test 1 Result:", result1);

  console.log("\n--- TEST 2: API Key as Header (x-goog-api-key) ---");
  const result2 = await page.evaluate(async () => {
    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-lite-001:generateContent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': 'FAKE_KEY_HEADER'
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: "Hello" }] }]
        })
      });
      return { type: 'success', status: response.status };
    } catch (e) {
      return { type: 'error', message: e.message, name: e.name };
    }
  });
  console.log("Test 2 Result:", result2);

  await new Promise(r => setTimeout(r, 1000));
  await browser.close();
})();

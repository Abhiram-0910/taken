import puppeteer from 'puppeteer';

async function testProvider(name, url, headers, iterations) {
  console.log(`\n======================================`);
  console.log(`TESTING PROVIDER: ${name} (${iterations} iterations)`);
  console.log(`======================================`);
  
  for (let i = 1; i <= iterations; i++) {
    console.log(`\n--- Run ${i} ---`);
    const browser = await puppeteer.launch();
    const page = await browser.newPage();
    
    // Log browser console
    page.on('console', msg => {
      if (msg.type() === 'error') console.log('[Browser Error]', msg.text());
    });
    
    page.on('request', req => {
      if (req.url().includes('openai.com') || req.url().includes('x.ai')) {
        console.log(`[Request] ${req.method()} ${req.url()}`);
        console.log(`[Request Headers]`, JSON.stringify(req.headers(), null, 2));
      }
    });
    
    page.on('response', res => {
      if (res.url().includes('openai.com') || res.url().includes('x.ai')) {
        console.log(`[Response] ${res.status()} ${res.url()}`);
        console.log(`[Response Headers]`, JSON.stringify(res.headers(), null, 2));
      }
    });

    page.on('requestfailed', req => {
      if (req.url().includes('openai.com') || req.url().includes('x.ai')) {
        console.log(`[Network Failed] ${req.method()} ${req.url()} - Error: ${req.failure()?.errorText}`);
      }
    });

    await page.goto('http://example.com');
    
    await page.evaluate(async (testUrl, testHeaders) => {
      try {
        await fetch(testUrl, {
          method: 'POST',
          headers: testHeaders,
          body: JSON.stringify({
            model: "fake-model",
            messages: [{ role: "user", content: "Hello" }]
          })
        });
      } catch (e) {
        // network error/CORS error caught by event listeners
      }
    }, url, headers);
    
    await new Promise(r => setTimeout(r, 1000));
    await browser.close();
  }
}

(async () => {
  // OpenAI: 5 times with FAKE_KEY
  await testProvider(
    'OpenAI (FAKE_KEY)', 
    'https://api.openai.com/v1/chat/completions', 
    {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer FAKE_KEY'
    },
    5
  );

  // OpenAI: 1 time with realistic key
  await testProvider(
    'OpenAI (sk-proj-FAKE_REALISTIC_KEY)', 
    'https://api.openai.com/v1/chat/completions', 
    {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer sk-proj-a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v2w3x4y5z6a7b8c9d0e1f2g3h4i5j6k7l8m9n0'
    },
    1
  );

  // Grok: 3 times with FAKE_KEY
  await testProvider(
    'Grok (FAKE_KEY)', 
    'https://api.x.ai/v1/chat/completions', 
    {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer FAKE_KEY'
    },
    3
  );

  // Grok: 3 times with realistic key
  await testProvider(
    'Grok (xai-FAKE_REALISTIC_KEY)', 
    'https://api.x.ai/v1/chat/completions', 
    {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer xai-a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v2w3x4y5z6a7b8c9d0e1f2g3h4i5j6k7l8m9n0'
    },
    3
  );

})();

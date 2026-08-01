import puppeteer from 'puppeteer';

(async () => {
  const browser = await puppeteer.launch();
  const page = await browser.newPage();
  
  page.on('request', req => {
    if (['openai.com', 'anthropic.com', 'x.ai', 'openrouter.ai'].some(domain => req.url().includes(domain))) {
      console.log(`\n[Request] ${req.method()} ${req.url()}`);
      console.log(`[Request Headers]`, JSON.stringify(req.headers(), null, 2));
    }
  });
  
  page.on('response', res => {
    if (['openai.com', 'anthropic.com', 'x.ai', 'openrouter.ai'].some(domain => res.url().includes(domain))) {
      console.log(`[Response] ${res.status()} ${res.url()}`);
      console.log(`[Response Headers]`, JSON.stringify(res.headers(), null, 2));
    }
  });

  page.on('requestfailed', req => {
    if (['openai.com', 'anthropic.com', 'x.ai', 'openrouter.ai'].some(domain => req.url().includes(domain))) {
      console.log(`[Failed] ${req.method()} ${req.url()} - Error: ${req.failure()?.errorText}`);
    }
  });

  page.on('console', msg => {
    if (msg.type() === 'error') {
      console.log('[Browser Error]', msg.text());
    }
  });

  await page.goto('http://example.com');
  
  const providers = [
    {
      name: 'OpenAI',
      url: 'https://api.openai.com/v1/chat/completions',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer FAKE_KEY'
      }
    },
    {
      name: 'Anthropic',
      url: 'https://api.anthropic.com/v1/messages',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': 'FAKE_KEY',
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      }
    },
    {
      name: 'Grok (xAI)',
      url: 'https://api.x.ai/v1/chat/completions',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer FAKE_KEY'
      }
    },
    {
      name: 'OpenRouter',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer FAKE_KEY',
        'HTTP-Referer': 'http://example.com',
        'X-Title': 'TAKEN'
      }
    }
  ];

  for (const p of providers) {
    console.log(`\n\n======================================`);
    console.log(`TESTING PROVIDER: ${p.name}`);
    console.log(`======================================`);
    
    await page.evaluate(async (url, headers) => {
      try {
        await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: "fake-model",
            messages: [{ role: "user", content: "Hello" }]
          })
        });
      } catch (e) {
        // We let the requestfailed/console catch the actual CORS errors
      }
    }, p.url, p.headers);
    
    await new Promise(r => setTimeout(r, 1500));
  }

  await browser.close();
})();

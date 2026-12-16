import {test, expect} from '@playwright/test';

test('landing page is truthful and routes into every supported generator', async ({page}, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', {name: 'Server config generators'})).toBeVisible();
  await expect(page.getByRole('navigation', {name: 'Config generators'}).getByRole('link')).toHaveCount(3);
  await expect(page.getByText(/testimonials|customers|deploy now|coming later|composed with intent/i)).toHaveCount(0);
  await page.screenshot({path: testInfo.outputPath('landing.png')});
  for (const path of ['/generators/nginx', '/generators/compose', '/generators/systemd']) {
    await page.locator(`.generator-link[href="${path}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await page.goto('/');
  }
});

test('direct routes and persistent switcher preserve generator functionality', async ({page}) => {
  await page.goto('/generators/nginx');
  await expect(page.getByRole('heading', {name: 'Nginx configuration'})).toBeVisible();
  await page.getByLabel('Active generator').selectOption('compose');
  await expect(page).toHaveURL(/\/generators\/compose$/);
  await page.getByLabel('Service name').fill('api');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByText('compose.yaml', {exact: true})).toBeVisible();
  await expect(page.locator('#output')).toContainText('127.0.0.1:8080:80');
  await expect(page.getByText('△ Native validator unavailable')).toBeVisible();
  await page.getByLabel('Active generator').selectOption('systemd');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByText('myapp.service', {exact: true})).toBeVisible();
  await expect(page.locator('#output')).toContainText('NoNewPrivileges=true');
  await page.getByLabel('Active generator').selectOption('compose');
  await expect(page.getByLabel('Service name')).toHaveValue('api');
});

test('Nginx uses typed composition, field diagnostics, TLS, and honest validation states', async ({page}) => {
  await page.goto('/generators/nginx');
  await page.getByText('What does Forge validate?', {exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Assumed Nginx compatibility inputs'})).toBeVisible();
  await expect(page.getByText(/assumed Nginx 1\.30\.6 target/)).toBeVisible();
  await expect(page.getByText(/http_gzip, http_headers, http_limit_conn, http_limit_req, http_log, http_map, http_proxy, http_rewrite, http_ssl/)).toBeVisible();
  await expect(page.getByText(/not properties discovered from your server/)).toBeVisible();
  await expect(page.getByText(/nginx -t.*was not run/)).toBeVisible();
  await page.getByLabel('Domain name').fill('bad; include /tmp/x');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByLabel('Domain name')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('[data-field-wrap]').filter({has: page.getByLabel('Domain name')}).locator('.field-error')).not.toBeEmpty();
  await expect(page.getByText('No artifact was created.')).toBeVisible();

  await page.getByLabel('Domain name').fill('secure.example.com');
  const https = page.locator('details[data-wardrobe-id$="-https"]').first();
  if (await https.getAttribute('open') === null) await https.locator('summary').click();
  await page.getByLabel('Enable HTTPS').check();
  await page.getByLabel('Certificate-chain path').fill('/etc/nginx/certs/secure.example.com.pem');
  await page.getByLabel('Private-key path').fill('/etc/nginx/private/secure.example.com.key');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.locator('#output')).toContainText('listen 443 ssl;');
  await expect(page.locator('#output')).toContainText('ssl_certificate /etc/nginx/certs/secure.example.com.pem;');
  await expect(page.getByText('✓ Input passed')).toBeVisible();
  await expect(page.getByText('✓ Static checks passed')).toBeVisible();
  await expect(page.getByText('△ Native validator unavailable')).toBeVisible();
  await expect(page.getByText('○ Target host not run')).toBeVisible();
});

test('WebSocket site fragments retain supporting artifacts and export copy, files, ZIP, and expansion', async ({page, context}, testInfo) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/generators/nginx');
  await page.getByLabel('Configuration mode').selectOption('advanced');
  await page.getByLabel('Output profile').selectOption('site-fragment');
  await page.getByLabel('Enable WebSocket support').check();
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  const siteArtifact = page.getByRole('button', {name: 'site.conf'});
  const sharedArtifact = page.getByRole('button', {name: 'http-shared.conf'});
  await expect(siteArtifact).toHaveAttribute('aria-pressed', 'true');
  await expect(sharedArtifact).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('2 required artifacts generated. Select a file to inspect it.')).toBeVisible();
  await siteArtifact.focus();
  await page.keyboard.press('Tab');
  await expect(sharedArtifact).toBeFocused();
  expect(await sharedArtifact.evaluate(button => getComputedStyle(button).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(sharedArtifact).toBeFocused();
  await expect(sharedArtifact).toHaveAttribute('aria-pressed', 'true');
  await expect(siteArtifact).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#artifact-role')).toHaveText('Supporting');
  await expect(page.locator('#output')).toContainText('map $http_upgrade $connection_upgrade');

  await page.getByRole('button', {name: 'Copy'}).click();
  await expect(page.getByText('http-shared.conf copied to the clipboard.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('map $http_upgrade');

  const fileDownload = page.waitForEvent('download');
  await page.getByRole('button', {name: /Download/}).click();
  expect((await fileDownload).suggestedFilename()).toBe('http-shared.conf');
  const zipDownload = page.waitForEvent('download');
  await page.getByRole('button', {name: 'ZIP'}).click();
  expect((await zipDownload).suggestedFilename()).toBe('forge-nginx-artifacts.zip');

  await page.getByRole('button', {name: 'Expand'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').locator('code')).toContainText('map $http_upgrade');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.evaluate(() => window.scrollTo({top: 0}));
  await page.screenshot({path: testInfo.outputPath('workspace-desktop.png')});
});

async function expectStaleResult(page) {
  await expect(page.getByText('Settings changed. Generate again to update the file.').first()).toBeVisible();
  await expect(page.locator('#output')).toHaveText('Settings changed. Generate again to update the file.');
  for (const name of ['Copy', /Download/, 'Expand']) await expect(page.getByRole('button', {name})).toBeDisabled();
  await expect(page.getByText('✓ Input passed')).toHaveCount(0);
  await expect(page.getByText('✓ Static checks passed')).toHaveCount(0);
  await expect(page.getByText('○ Input not run')).toBeVisible();
  await expect(page.getByText('○ Static checks not run')).toBeVisible();
}

async function captureFullPageEvidence(page, path) {
  const captureStyles = await page.addStyleTag({content: `
    .skip-link { display: none !important; }
    .validation-bar { position: static !important; }
  `});
  await page.screenshot({path, fullPage: true});
  await captureStyles.evaluate(element => element.remove());
}

test('edited Nginx, Compose, and systemd inputs invalidate stale output until regeneration', async ({page}) => {
  await page.goto('/generators/nginx');
  await page.getByLabel('Configuration mode').selectOption('advanced');
  await page.getByLabel('Output profile').selectOption('site-fragment');
  await page.getByLabel('Enable WebSocket support').check();
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByRole('button', {name: 'ZIP'})).toBeEnabled();
  await page.getByLabel('Domain name').fill('changed.example.com');
  await expectStaleResult(page);
  await expect(page.getByRole('button', {name: 'ZIP'})).toBeHidden();
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.locator('#output')).toContainText('changed.example.com');
  await expect(page.getByRole('button', {name: 'Copy'})).toBeEnabled();

  await page.goto('/generators/compose');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await page.getByLabel('Host port').fill('9090');
  await expectStaleResult(page);
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.locator('#output')).toContainText('127.0.0.1:9090:80');

  await page.goto('/generators/systemd');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await page.getByLabel('Description').fill('Changed application');
  await expectStaleResult(page);
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.locator('#output')).toContainText('Description=Changed application');
});

test('static website and SPA fallback invoke the matching capability flow', async ({page}) => {
  await page.goto('/generators/nginx');
  await page.getByRole('radio', {name: 'Static Site'}).check();
  await expect(page.getByLabel('Document root')).toBeVisible();
  await expect(page.getByLabel('Upstream host')).toHaveCount(0);
  await page.getByLabel('Document root').fill('/srv/www/app');
  await page.getByLabel('Single Page Application fallback').check();
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.locator('#output')).toContainText('root /srv/www/app;');
  await expect(page.locator('#output')).toContainText('try_files $uri $uri/ /index.html;');
  await expect(page.locator('#output')).not.toContainText('proxy_pass');
});

test('traffic-limiting controls map to typed request and connection capabilities', async ({page}) => {
  await page.goto('/generators/nginx');
  await page.getByLabel('Configuration mode').selectOption('advanced');
  await page.getByLabel('Enable per-IP request limiting').check();
  await page.getByLabel('Enable per-IP connection limiting').check();
  await page.getByLabel('Traffic policy ID').fill('edge-api');
  await page.getByLabel('Requests per interval').fill('25');
  await page.getByLabel('Burst', {exact: true}).fill('40');
  await page.getByLabel('Concurrent requests per IP').fill('75');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.locator('#output')).toContainText('limit_req_zone $binary_remote_addr zone=forge_req_edge_api:10m rate=25r/s;');
  await expect(page.locator('#output')).toContainText('limit_conn_zone $binary_remote_addr zone=forge_conn_edge_api:10m;');
  await expect(page.locator('#output')).toContainText('limit_req zone=forge_req_edge_api burst=40 nodelay;');
  await expect(page.locator('#output')).toContainText('limit_conn forge_conn_edge_api 75;');
  await expect(page.getByText('✓ Input passed')).toBeVisible();
});

test('traffic policy injection is rejected without producing an artifact', async ({page}) => {
  await page.goto('/generators/nginx');
  await page.getByLabel('Configuration mode').selectOption('advanced');
  await page.getByLabel('Enable per-IP request limiting').check();
  await page.getByLabel('Traffic policy ID').fill('edge; include /tmp/x');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByLabel('Traffic policy ID')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('No artifact was created.')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Copy'})).toBeDisabled();
});

test('advanced Nginx Studio composes multi-site, routes, upstreams, passive failures, logging, and SPA output', async ({page}) => {
  await page.goto('/generators/nginx');
  await page.getByLabel('Configuration mode').selectOption('advanced');
  await page.getByLabel('Output profile').selectOption('site-fragment');
  await page.getByLabel('Use a load-balanced upstream group').check();
  await page.getByLabel('Balancing strategy').selectOption('least-connections');
  await page.getByLabel('Weight').first().fill('4');
  await page.getByLabel('Maximum failures').first().fill('3');
  await page.getByLabel('Failure timeout (seconds)').first().fill('45');
  await page.getByRole('button', {name: 'Add route'}).click();
  await expect(page.getByLabel('Location prefix')).toBeFocused();
  await page.getByLabel('Location prefix').fill('/socket/');
  await page.getByLabel('Enable WebSocket upgrade').check();
  await page.getByLabel('Configure site logging').check();
  await page.getByLabel('Access-log preset').selectOption('forge-json');

  await page.getByRole('button', {name: 'Add site'}).click();
  await expect(page.getByLabel('Site ID').nth(1)).toBeFocused();
  await page.getByLabel('Site ID').nth(1).fill('static-app');
  await page.getByLabel('Domain name').nth(1).fill('static.example.com');
  await page.getByRole('radio', {name: 'Static Site'}).nth(1).check();
  await page.getByLabel('Document root').fill('/srv/www/static-app');
  await page.getByLabel('Single Page Application fallback').check();

  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.locator('#output')).toContainText('location /socket/');
  await expect(page.locator('#output')).toContainText('server_name static.example.com;');
  await expect(page.locator('#output')).toContainText('try_files $uri $uri/ /index.html;');
  await page.getByRole('button', {name: 'http-shared.conf'}).click();
  await expect(page.locator('#output')).toContainText('least_conn;');
  await expect(page.locator('#output')).toContainText('weight=4 max_fails=3 fail_timeout=45s');
  await expect(page.locator('#output')).toContainText('log_format forge_json');
  await expect(page.getByRole('button', {name: 'ZIP'})).toBeEnabled();
});

test('dynamic Nginx collections invalidate stale output and keep security diagnostics contextual', async ({page}) => {
  await page.goto('/generators/nginx');
  await page.getByLabel('Configuration mode').selectOption('advanced');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await page.getByRole('button', {name: 'Add route'}).click();
  await expectStaleResult(page);
  await page.getByLabel('Target host').fill('127.0.0.1; include /tmp/payload');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByLabel('Target host')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('No artifact was created.')).toBeVisible();

  await page.getByLabel('Target host').fill('127.0.0.1');
  await page.getByRole('button', {name: 'Add site'}).click();
  await page.getByLabel('Domain name').nth(1).fill('app.example.com');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.locator('.site-message').filter({hasText: /conflict|overlap|same server name/i}).first()).toBeVisible();
  await expect(page.getByRole('button', {name: 'Copy'})).toBeDisabled();
});

test('M1-B security and performance controls map to typed Nginx capabilities', async ({page}) => {
  await page.goto('/generators/nginx');
  await page.getByLabel('Configuration mode').selectOption('advanced');
  const https = page.locator('details[data-wardrobe-id$="-https"]').first();
  if (await https.getAttribute('open') === null) await https.locator('summary').click();
  await page.getByLabel('Enable HTTPS').check();
  await page.getByLabel('Enable secure response headers').check();
  await page.getByLabel('Security preset').selectOption('strict');
  await page.getByLabel('HSTS policy').selectOption('one-year');
  await page.getByLabel('Configure bounded request handling').check();
  await page.getByLabel('Maximum request body (MiB)').fill('25');
  await page.getByLabel('Proxy read timeout (seconds)').fill('180');
  await page.getByLabel('Enable gzip compression').check();
  await page.getByLabel('MIME preset').selectOption('broad');
  await page.getByLabel('Compression level').fill('6');
  await page.getByLabel('Configure proxy buffering').check();
  await page.getByLabel('Buffering profile').selectOption('streaming');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  const output = page.locator('#output');
  await expect(output).toContainText('add_header Content-Security-Policy');
  await expect(output).toContainText('add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;');
  await expect(output).toContainText('client_max_body_size 25m;');
  await expect(output).toContainText('proxy_read_timeout 180s;');
  await expect(output).toContainText('gzip_comp_level 6;');
  await expect(output).toContainText('proxy_buffering off;');
  await expect(output).toContainText('proxy_request_buffering off;');
  await expect(page.getByText(/Compression can expose secrets/)).toBeVisible();
  await expect(page.getByText('✓ Input passed')).toBeVisible();
});

test('M1-B dependencies, bounds and injection diagnostics block export at the field', async ({page}) => {
  await page.goto('/generators/nginx');
  await page.getByLabel('Configuration mode').selectOption('advanced');
  await page.getByLabel('Enable secure response headers').check();
  await page.getByLabel('HSTS policy').selectOption('one-year');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByLabel('HSTS policy')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('No artifact was created.')).toBeVisible();

  await page.getByLabel('HSTS policy').selectOption('off');
  await page.getByLabel('Configure bounded request handling').check();
  await page.getByLabel('Proxy connect timeout (seconds)').fill('76');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByLabel('Proxy connect timeout (seconds)')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', {name: 'Copy'})).toBeDisabled();

  await page.getByLabel('Proxy connect timeout (seconds)').evaluate(input => {
    input.type = 'text';
    input.value = '10; return 200';
    input.dispatchEvent(new Event('input', {bubbles: true}));
  });
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByLabel('Proxy connect timeout (seconds)')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('No artifact was created.')).toBeVisible();
});

test('mobile layout stacks panels and retains labelled keyboard controls', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-chromium', 'Mobile geometry is verified in the mobile project.');
  await page.goto('/generators/nginx');
  const configuration = await page.locator('.configuration-panel').boundingBox();
  const preview = await page.locator('.preview-panel').boundingBox();
  expect(configuration).not.toBeNull(); expect(preview).not.toBeNull();
  expect(preview.y).toBeGreaterThan(configuration.y + configuration.height - 2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await expect(page.getByLabel('Domain name')).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('workspace-mobile.png')});
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
});

test('captures reproducible Forge visual review evidence at fixed viewports', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium', 'One deterministic visual evidence set is sufficient.');
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/');
  await captureFullPageEvidence(page, testInfo.outputPath('visual-landing-desktop.png'));

  await page.goto('/generators/nginx');
  await page.getByLabel('Configuration mode').selectOption('advanced');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await captureFullPageEvidence(page, testInfo.outputPath('visual-nginx-generated-desktop.png'));

  await page.getByLabel('Output profile').selectOption('site-fragment');
  await page.getByLabel('Enable WebSocket support').check();
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await page.getByRole('button', {name: 'http-shared.conf'}).click();
  await captureFullPageEvidence(page, testInfo.outputPath('visual-nginx-multifile-desktop.png'));

  await page.getByLabel('Domain name').fill('invalid;domain');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await captureFullPageEvidence(page, testInfo.outputPath('visual-validation-error-desktop.png'));

  await page.setViewportSize({width: 820, height: 1180});
  await page.goto('/generators/nginx');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/generators/nginx');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await captureFullPageEvidence(page, testInfo.outputPath('visual-nginx-mobile.png'));
});

test('Capability Wardrobe composes the basic reverse-proxy example and surfaces a collapsed TLS error', async ({page}) => {
  await page.goto('/generators/nginx');
  await expect(page.getByRole('radio', {name: 'Reverse Proxy'})).toBeChecked();
  await expect(page.getByLabel('Domain name')).toHaveValue('app.example.com');
  await expect(page.getByLabel('Upstream port')).toHaveValue('3000');
  await expect(page.getByLabel('Enable WebSocket support')).toBeHidden();
  await page.getByText('Path routing & WebSockets', {exact: true}).click();
  await page.getByLabel('Enable WebSocket support').check();
  await page.getByText('Rate & connection limits', {exact: true}).click();
  await page.getByLabel('Enable per-IP request limiting').check();
  await expect(page.locator('#nginx-review-sites')).toContainText('WebSockets · Rate limit: 10 req/s');
  await page.getByLabel('Output profile').selectOption('site-fragment');
  await expect(page.locator('#nginx-review-profile')).toContainText('any required shared files');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.locator('#output')).toContainText('proxy_pass http://127.0.0.1:3000');
  await expect(page.locator('#output')).toContainText('limit_req ');
  await expect(page.locator('#output')).toContainText('proxy_set_header Upgrade');
  await expect(page.locator('#artifact-tabs button')).toHaveCount(2);
  await page.getByText('TLS certificate & redirect', {exact: true}).click();
  await page.getByLabel('Enable HTTPS').check();
  await page.getByLabel('Certificate-chain path').fill('');
  await page.getByText('TLS certificate & redirect', {exact: true}).click();
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByLabel('Certificate-chain path')).toBeVisible();
  await expect(page.getByLabel('Certificate-chain path')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#filename')).toHaveText('Generation blocked');
});

test('Nginx runbook follows the generated files and clears when settings change', async ({page, context}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/generators/nginx');
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByText('Review the full configuration.')).toBeVisible();
  await expect(page.getByText('Native test and target host not checked')).toBeVisible();
  expect(await page.locator('#preview').evaluate(pre => pre.scrollHeight <= pre.clientHeight + 1)).toBe(true);
  await page.getByLabel('Output profile').selectOption('site-fragment');
  await expect(page.getByText('Review the full configuration.')).toHaveCount(0);
  await expect(page.locator('#preview-lines')).toBeHidden();
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByText('Place the site file.')).toBeVisible();
  await expect(page.getByText('Place the shared file.')).toHaveCount(0);
  await page.getByText('Path routing & WebSockets', {exact:true}).click();
  await page.getByLabel('Enable WebSocket support').check();
  await page.getByRole('button', {name: 'Generate configuration'}).click();
  await expect(page.getByText('Place the shared file.')).toBeVisible();
  await expect(page.getByText(/WebSocket enabled/)).toBeVisible();
  await page.getByRole('button', {name: 'http-shared.conf'}).click();
  const content = await page.locator('#output').textContent();
  await expect(page.locator('#preview-lines')).toBeVisible();
  expect((await page.locator('#preview-lines').textContent()).split('\n')).toHaveLength(content.trimEnd().split('\n').length);
  await page.getByRole('button', {name: 'Copy', exact:true}).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(content);
});

test('grouped wardrobe reflects current settings without selecting or generating automatically', async ({page}) => {
  await page.goto('/generators/nginx');
  await expect(page.getByRole('heading', {name:'app.example.com'})).toHaveCount(1);
  await expect(page.locator('.wardrobe-group h4')).toHaveText(['Routing','HTTPS','Security','Performance','Logging']);
  await expect(page.locator('#site-1-routing-status')).toBeEmpty();
  await page.getByText('Path routing & WebSockets',{exact:true}).click();
  await page.getByLabel('Enable WebSocket support').check();
  await expect(page.locator('#site-1-routing-status')).toHaveText('WebSockets on');
  await page.getByText('Rate & connection limits',{exact:true}).click();
  await page.getByLabel('Enable per-IP request limiting').check();
  await page.getByLabel('Requests per interval').fill('25');
  await expect(page.locator('#site-1-traffic-status')).toHaveText('25 req/s');
  await page.getByLabel('Domain name').fill('api.example.com');
  await expect(page.getByRole('heading',{name:'api.example.com'})).toHaveCount(1);
  await expect(page.locator('#filename')).toHaveText('No file generated');
  await page.getByRole('radio',{name:'Static Site'}).check();
  await expect(page.locator('.wardrobe-group h4')).toHaveText(['HTTPS','Security','Performance','Logging']);
  await expect(page.locator('#site-1-traffic-status')).toHaveText('25 req/s');
});

test('Generate stays beside desktop files even when editing below the fold', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium', 'Desktop uses a sticky preview.');
  await page.setViewportSize({width:1360,height:820});
  await page.goto('/generators/nginx');
  await page.getByLabel('Configuration mode').selectOption('advanced');
  await page.getByLabel('Output profile').scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(800);
  const generate = page.getByRole('button',{name:'Generate configuration',exact:true});
  await expect(generate).toHaveCount(1);
  await expect(generate).toBeInViewport();
  await generate.click();
  await expect(page.locator('#output')).toContainText('proxy_pass');
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(8);
  await page.evaluate(() => window.scrollTo({top:document.documentElement.scrollHeight, behavior:'instant'}));
  const button = await generate.boundingBox();
  expect(button.y).toBeGreaterThanOrEqual(0);
  expect(button.y + button.height).toBeLessThanOrEqual(820);
});

test('mobile Generate jumps to files only after success and focuses errors otherwise', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-chromium', 'Stacked mobile layout.');
  await page.goto('/generators/nginx');
  const generate = page.getByRole('button',{name:'Generate configuration',exact:true});
  const title = page.getByRole('heading',{name:/Generated files/});
  await page.getByLabel('Domain name').fill('bad;include');
  await generate.click();
  await expect(page.getByLabel('Domain name')).toBeFocused();
  await expect(page.getByLabel('Domain name')).toBeInViewport();
  await expect(title).not.toBeFocused();
  await page.getByLabel('Domain name').fill('app.example.com');
  await generate.click();
  await expect(title).toBeFocused();
  await expect(title).toBeInViewport();
  await expect(page.locator('#output')).toContainText('proxy_pass http://127.0.0.1:3000');
  await expect(page.getByRole('button',{name:'Copy',exact:true})).toBeEnabled();
});

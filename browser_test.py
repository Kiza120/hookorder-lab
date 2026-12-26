"""Real Chromium QA; CHROMIUM_PATH may point to a compatible executable."""
import json, os, pathlib, tempfile
from playwright.sync_api import sync_playwright, expect
ROOT=pathlib.Path(__file__).resolve().parent
def suite(browser, label, viewport):
    page=browser.new_page(viewport=viewport,accept_downloads=True)
    requests=[]
    page.on('request',lambda r:requests.append(r.url) if r.url.startswith(('http://','https://')) else None)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto((ROOT/'index.html').as_uri())
    expect(page.locator('#feedback')).to_contain_text('6 events')
    assert page.locator('#timeline tr').count()==9
    assert [x.inner_text() for x in page.locator('.metric').all()]==['2','2','0']
    assert page.locator('#states tr').count()==4
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    if label=='desktop':
        page.screenshot(path=str(ROOT/'dashboard.png'),full_page=False)
    page.select_option('#mode','unguarded')
    expect(page.locator('#states')).to_contain_text('Mismatch')
    page.select_option('#preset','stale')
    expect(page.locator('#feedback')).to_contain_text('2 events')
    assert [x.inner_text() for x in page.locator('.metric').all()]==['1','1','0']
    page.select_option('#mode','revision')
    expect(page.locator('#timeline')).to_contain_text('Stale skipped')
    page.select_option('#preset','ack')
    expect(page.locator('#timeline')).to_contain_text('ACK lost')
    page.select_option('#preset','missing')
    expect(page.locator('#unresolved')).to_contain_text('e2')
    page.fill('#retries','0')
    expect(page.locator('#export')).to_be_disabled()
    page.click('#run')
    expect(page.locator('#unresolved')).to_contain_text('e1, e2')
    page.fill('#retries','5')
    page.click('#run')
    expect(page.locator('#feedback')).to_contain_text('maxRetries')
    expect(page.locator('#export')).to_be_disabled()
    page.click('#reset')
    expect(page.locator('#feedback')).to_contain_text('6 events')
    with page.expect_download() as downloaded:
        page.click('#export')
    report=downloaded.value
    with tempfile.TemporaryDirectory() as td:
        target=pathlib.Path(td)/report.suggested_filename
        report.save_as(target)
        data=json.loads(target.read_text())
        assert data['results'][2]['summary']['entitiesDiverged']==0
    page.click('#clear')
    expect(page.locator('#source')).to_have_value('')
    expect(page.locator('#export')).to_be_disabled()
    page.fill('#source','not json')
    page.click('#run')
    expect(page.locator('#feedback')).to_contain_text('Invalid JSON')
    # Untrusted local strings are rendered as text, never as HTML.
    scenario={'events':[{'id':'i1','entity':'e1','revision':1,'value':'<img src=x onerror=alert(1)>'}],'deliveries':[{'eventId':'i1','at':1,'result':'ack'}]}
    page.on('dialog',lambda dialog:(_ for _ in ()).throw(AssertionError('unexpected dialog')))
    page.locator('#import').set_input_files({'name':'test.json','mimeType':'application/json','buffer':json.dumps(scenario).encode()})
    expect(page.locator('#feedback')).to_contain_text('1 events')
    expect(page.locator('#states')).to_contain_text('<img src=x onerror=alert(1)>')
    assert page.locator('#states img').count()==0
    page.locator('#import').set_input_files({'name':'bad.json','mimeType':'application/json','buffer':b'{}'})
    expect(page.locator('#feedback')).to_contain_text('expected exactly')
    expect(page.locator('#export')).to_be_disabled()
    page.click('#reset')
    expect(page.locator('#export')).to_be_enabled()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    assert not errors,errors
    assert not requests,requests
    print(f'PASS {label}: preset changes, 3 modes, retry bounds, state and timeline, invalid input, file import/XSS-safe rendering, JSON export, reset/clear, no HTTP(S), no horizontal page overflow')
    page.close()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None,args=['--no-sandbox'])
    print('Chromium', browser.version)
    suite(browser,'desktop',{'width':1440,'height':1000})
    suite(browser,'mobile-width',{'width':390,'height':844})
    browser.close()

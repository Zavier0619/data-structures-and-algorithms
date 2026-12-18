"""Browser-based regression tests for the Tower of Hanoi coursework app.
Requires Python Playwright and a Chromium executable.
"""
from playwright.sync_api import sync_playwright
import json
from pathlib import Path
BASE=str(Path(__file__).resolve().parents[1]) + '/'
results=[]
def record(name, ok, detail=''):
    results.append({'test':name,'result':'PASS' if ok else 'FAIL','detail':detail})

def load_source():
    html=open(BASE+'index.html',encoding='utf-8').read()
    css=open(BASE+'styles.css',encoding='utf-8').read()
    js=open(BASE+'app.js',encoding='utf-8').read()
    return html.replace('<link rel="stylesheet" href="styles.css" />','<style>'+css+'</style>').replace('<script src="app.js"></script>','<script>'+js+'</script>')

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True, executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    html=load_source()
    page=browser.new_page(viewport={'width':1440,'height':1100}, device_scale_factor=1)
    errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_content(html, wait_until='load')
    page.screenshot(path=BASE+'assets/app-desktop.png', full_page=True)
    record('Initial 3-disk render', page.locator('#minimum-count').inner_text()=='7' and page.locator('#game-stack-0 .disk').count()==3 and page.locator('#game-stack-1 .disk').count()==0 and page.locator('#game-stack-2 .disk').count()==0)

    page.locator('#start-button').click()
    record('Challenge starts on button click', page.locator('#timer-state').inner_text()=='Running' and page.locator('[data-peg="0"]').is_enabled())

    # TC-01: selecting an empty peg as source must be rejected.
    page.locator('[data-peg="1"]').click()
    record('TC-01 empty source peg', 'Source peg contains no disks' in page.locator('#status-text').inner_text() and page.locator('#move-count').inner_text()=='0', page.locator('#status-text').inner_text())

    # TC-02: expose Disk 3 on A and Disk 1 on C, then attempt the illegal move.
    for a,b in [(0,1),(0,2),(1,2)]:
        page.locator(f'[data-peg="{a}"]').click(); page.locator(f'[data-peg="{b}"]').click()
    page.locator('[data-peg="0"]').click(); page.locator('[data-peg="2"]').click()
    record('TC-02 larger disk on smaller disk blocked', 'cannot be placed on smaller' in page.locator('#status-text').inner_text() and page.locator('#move-count').inner_text()=='3', page.locator('#status-text').inner_text())

    # Restart does not reset the global clock.
    page.wait_for_timeout(1100)
    before_restart=page.locator('#timer-display').inner_text()
    page.locator('#restart-button').click()
    record('Restart resets only the current puzzle', page.locator('#move-count').inner_text()=='0' and page.locator('#timer-state').inner_text()=='Running', f'timer={before_restart}->{page.locator("#timer-display").inner_text()}')

    # TC-04: execute five valid moves, then undo one.
    optimal_first_five=[(0,2),(0,1),(2,1),(0,2),(1,0)]
    for a,b in optimal_first_five:
        page.locator(f'[data-peg="{a}"]').click(); page.locator(f'[data-peg="{b}"]').click()
    page.locator('#undo-button').click()
    state=page.evaluate('window.HanoiApp.getState()')
    record('TC-04 undo after five moves', state['moveCount']==4 and state['pegs']==[[],[2,1],[3]], f"moves={state['moveCount']}, pegs={state['pegs']}")

    page.locator('#hint-button').click()
    record('Hint finds a legal route from a non-initial state', page.locator('#total-hints').inner_text()=='1' and page.locator('#status-text').inner_text().startswith('Hint:'))

    before_difficulty=page.locator('#timer-display').inner_text()
    page.wait_for_timeout(1100)
    page.locator('[data-difficulty="4"]').click()
    after_difficulty=page.locator('#timer-display').inner_text()
    record('Difficulty change preserves global timer', page.locator('#minimum-count').inner_text()=='15' and page.locator('#timer-state').inner_text()=='Running' and after_difficulty!='20:00', f'{before_difficulty}->{after_difficulty}')

    before_walkthrough=page.locator('#timer-display').inner_text()
    page.locator('#autoplay-button').click(); page.wait_for_timeout(1200); page.locator('#pause-button').click()
    after_walkthrough=page.locator('#timer-display').inner_text()
    record('TC-05 walkthrough autoplay and pause do not stop clock', int(page.locator('#learning-step-label').inner_text().split()[1])>=1 and page.locator('#timer-state').inner_text()=='Running' and after_walkthrough!='20:00', f"{page.locator('#learning-step-label').inner_text()}, {before_walkthrough}->{after_walkthrough}")

    page.locator('[data-difficulty="3"]').click()
    record('3-disk learning mode has exact 7-step solution', page.locator('#solution-list li').count()==7)
    page.locator('[data-difficulty="5"]').click()
    record('5-disk mode has 31-move minimum and distinct disks', page.locator('#minimum-count').inner_text()=='31' and page.locator('#game-stack-0 .disk').count()==5)

    mobile=browser.new_page(viewport={'width':390,'height':844}, device_scale_factor=1)
    mobile.set_content(html, wait_until='load')
    mobile.screenshot(path=BASE+'assets/app-mobile.png', full_page=True)
    width=mobile.locator('body').evaluate('(el)=>el.scrollWidth')
    view=mobile.locator('body').evaluate('(el)=>el.clientWidth')
    record('Mobile responsive layout has no horizontal overflow', width<=view+1, f'body scrollWidth={width}, clientWidth={view}')
    mobile.close()

    # Solve all three levels with the recursive solver through the real click interface.
    solver_page=browser.new_page(viewport={'width':1280,'height':900})
    solver_errors=[]
    solver_page.on('pageerror', lambda e: solver_errors.append(str(e)))
    solver_page.set_content(html, wait_until='load')
    solver_page.locator('#start-button').click()
    final_state=solver_page.evaluate('''() => {
      function solve(n) {
        const moves=window.HanoiApp.solveHanoi(n,0,1,2);
        for (const move of moves) {
          document.querySelector(`[data-peg="${move.from}"]`).click();
          document.querySelector(`[data-peg="${move.to}"]`).click();
        }
      }
      solve(3);
      const three=window.HanoiApp.getState();
      document.querySelector('#next-level-button').click();
      solve(4);
      const four=window.HanoiApp.getState();
      document.querySelector('#next-level-button').click();
      solve(5);
      return {three,four,final:window.HanoiApp.getState()};
    }''')
    record('3/4/5 disk levels solved at mathematical minimum', final_state['three']['moveCount']==7 and final_state['four']['moveCount']==15 and final_state['final']['moveCount']==31 and final_state['final']['totalMovesExecuted']==53 and final_state['final']['puzzlesCompleted']==3 and final_state['final']['completedDifficulties']==[3,4,5], json.dumps(final_state['final']))
    record('Recursive solver UI has no runtime errors', len(solver_errors)==0, '; '.join(solver_errors))

    # Verify the two visual alert thresholds by advancing wall-clock time in a test page.
    warning_page=browser.new_page(viewport={'width':1280,'height':900})
    warning_errors=[]
    warning_page.on('pageerror', lambda e: warning_errors.append(str(e)))
    warning_page.set_content(html, wait_until='load')
    warning_page.locator('#start-button').click()
    base_now=warning_page.evaluate('Date.now()')
    warning_page.evaluate('(base)=>{ window.__realDateNow=Date.now; Date.now=()=>base+15*60*1000; }', base_now)
    warning_page.wait_for_timeout(350)
    five_minute=warning_page.locator('#timer-alert').inner_text()
    warning_page.evaluate('(base)=>{ Date.now=()=>base+19*60*1000; }', base_now)
    warning_page.wait_for_timeout(350)
    one_minute=warning_page.locator('#timer-alert').inner_text()
    record('Five-minute and one-minute visual alerts', 'Five minutes remaining' in five_minute and 'Final minute' in one_minute, f'5m={five_minute}; 1m={one_minute}')
    warning_page.evaluate('(base)=>{ Date.now=()=>base+20*60*1000; }', base_now)
    warning_page.wait_for_timeout(350)
    record('00:00 ends gameplay after warning thresholds', warning_page.locator('#summary-modal').is_visible() and warning_page.locator('[data-peg="0"]').is_disabled() and warning_page.locator('[data-difficulty="4"]').is_disabled())
    record('Timer warning page has no runtime errors', len(warning_errors)==0, '; '.join(warning_errors))

    # TC-03: accelerated test-only clock verifies timeout and summary without waiting 20 minutes.
    timer_page=browser.new_page(viewport={'width':1280,'height':900})
    timer_errors=[]
    timer_page.on('pageerror', lambda e: timer_errors.append(str(e)))
    test_html=html.replace("const testDuration = Number(new URLSearchParams(window.location.search).get('testTimer'));", 'const testDuration = 1800;')
    timer_page.set_content(test_html, wait_until='load')
    timer_page.locator('#start-button').click()
    timer_page.wait_for_timeout(2400)
    record('TC-03 timeout locks gameplay and displays final summary', timer_page.locator('#summary-modal').is_visible() and timer_page.locator('#summary-title').inner_text()=="Time’s up!" and timer_page.locator('[data-peg="0"]').is_disabled(), timer_page.locator('#timer-display').inner_text())
    timer_page.locator('#summary-close').click()
    record('Final summary modal can be dismissed', timer_page.locator('#summary-modal').is_hidden())
    record('Accelerated timer page has no runtime errors', len(timer_errors)==0, '; '.join(timer_errors))

    record('Main gameplay page has no JavaScript runtime errors', len(errors)==0, '; '.join(errors))
    browser.close()

print(json.dumps(results,indent=2))
with open(BASE+'tests/qa_results.json','w',encoding='utf-8') as f: json.dump(results,f,indent=2)
if any(r['result']=='FAIL' for r in results): raise SystemExit(1)

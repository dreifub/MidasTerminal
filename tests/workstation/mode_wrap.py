"""Run an existing v1.7.4 test suite with the workstation in a given mode.
usage: MODE=CLASSIC|TRADER python3 mode_wrap.py suite.py args...  (CLASSIC presets mt.ws so the page opens on the classic screen)"""
import os, sys, runpy
from playwright.sync_api._generated import Browser
MODE = os.environ.get('MODE', 'CLASSIC')
INIT = "try{if(!sessionStorage.getItem('wsinit')){sessionStorage.setItem('wsinit','1');localStorage.setItem('mt.ws',JSON.stringify({v:1,active:'%s',list:{}}))}}catch(e){}" % MODE
orig = Browser.new_page
def new_page(self, *a, **k):
    c = self.new_context(*a, **k); c.add_init_script(INIT); return c.new_page()
Browser.new_page = new_page
suite = sys.argv[1]; sys.argv = sys.argv[1:]; sys.path.insert(0, os.path.dirname(os.path.abspath(suite)))
runpy.run_path(suite, run_name='__main__')

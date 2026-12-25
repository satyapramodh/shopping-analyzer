"""
Playwright smoke test for the Costco Dashboard at http://localhost:8000.
Set COSTCO_RECEIPTS_DIR to a directory containing test receipt JSON files.
"""
from playwright.sync_api import sync_playwright
import json
import os

def test_dashboard():
    data_dir = os.environ.get("COSTCO_RECEIPTS_DIR")
    if not data_dir:
        raise RuntimeError("Set COSTCO_RECEIPTS_DIR to a directory containing test receipt JSON files.")

    # Find JSON files
    json_files = [f for f in os.listdir(data_dir) if f.endswith('.json')]
    print(f"Found JSON files: {json_files}")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=False)  # Set to True for headless
        page = browser.new_page()

        # Collect console errors
        errors = []
        page.on("console", lambda msg: errors.append(f"[{msg.type}] {msg.text}") if msg.type in ["error", "warning"] else None)
        page.on("pageerror", lambda err: errors.append(f"[PAGE ERROR] {err}"))

        print("Navigating to dashboard...")
        page.goto("http://localhost:8000/index.html")
        page.wait_for_load_state("networkidle")

        print("Page loaded. Checking for initial errors...")
        for err in errors:
            print(f"  {err}")

        # Take screenshot of initial state
        page.screenshot(path="screenshot_initial.png")
        print("Screenshot saved: screenshot_initial.png")

        # Try to upload a JSON file
        if json_files:
            file_path = os.path.join(data_dir, json_files[0])
            print(f"\nUploading file: {file_path}")

            # Find the file input
            file_input = page.locator('input[type="file"]')
            if file_input.count() > 0:
                file_input.set_input_files(file_path)
                page.wait_for_timeout(3000)  # Wait for processing

                print("\nErrors after file upload:")
                for err in errors:
                    print(f"  {err}")

                # Take screenshot after upload
                page.screenshot(path="screenshot_after_upload.png")
                print("Screenshot saved: screenshot_after_upload.png")

                # Check status message
                status = page.locator('#status')
                if status.count() > 0:
                    print(f"Status: {status.text_content()}")
            else:
                print("File input not found!")

        # Try clicking through tabs to check for errors
        tabs = ['overview', 'products', 'categories', 'discounts', 'refunds', 'gas', 'payments', 'price-analysis', 'analysis', 'forecast']
        for tab in tabs:
            try:
                btn = page.locator(f'.tab-btn[data-tab="{tab}"]')
                if btn.count() == 0:
                    btn = page.locator(f'button:has-text("{tab}")', strict=False)
                if btn.count() > 0:
                    print(f"\nClicking tab: {tab}")
                    btn.first.click()
                    page.wait_for_timeout(500)
            except Exception as e:
                print(f"Error clicking {tab}: {e}")

        print("\n=== Final Error Summary ===")
        for err in errors:
            print(f"  {err}")

        page.screenshot(path="screenshot_final.png")
        print("\nScreenshot saved: screenshot_final.png")

        browser.close()

        return errors

if __name__ == "__main__":
    errors = test_dashboard()
    print(f"\nTotal errors/warnings: {len(errors)}")

import XCTest

final class FixtureUITests: XCTestCase {
    func testTap() {
        let app = XCUIApplication()
        app.launch()
        app.buttons["Tap me"].tap()
        XCTAssertTrue(app.staticTexts["Tapped 1"].waitForExistence(timeout: 20))
    }

    func testFails() { XCTFail("expected failure") }
}

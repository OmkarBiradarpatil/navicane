import XCTest
@testable import NavicaneCore

final class TelemetryProtocolTests: XCTestCase {
    func testValidTelemetryAndNullDistance() {
        let json = """
        {"v":1,"type":"SENSOR_TELEMETRY","seq":10,"ts":5000,"s":[{"id":"F","cm":115,"q":"OK","h":"OK","t":4990},{"id":"L","cm":null,"q":"TO","h":"OK","t":4995}]}
        """
        let data = Data(json.utf8)
        if case .telemetry(let frame) = TelemetryParser.parse(data: data) {
            XCTAssertEqual(frame.seq, 10)
            XCTAssertEqual(frame.s.count, 2)
            XCTAssertNil(frame.s[1].cm)
        } else {
            XCTFail("Expected valid telemetry frame")
        }
    }

    func testInvalidVersionRejected() {
        let data = Data(#"{"v":99,"type":"SENSOR_TELEMETRY","seq":1,"ts":1,"s":[]}"#.utf8)
        if case .invalid = TelemetryParser.parse(data: data) {
            // Expected
        } else {
            XCTFail("Unsupported protocol version must be rejected")
        }
    }

    func testSequenceDeduplication() {
        let tracker = SequenceTracker()
        XCTAssertTrue(tracker.accept(1))
        XCTAssertFalse(tracker.accept(1))
        XCTAssertFalse(tracker.accept(0))
        XCTAssertTrue(tracker.accept(2))
    }
}

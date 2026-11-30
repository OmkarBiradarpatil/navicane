import Foundation
import CoreLocation
#if canImport(UIKit)
import UIKit
#endif

public final class NavicaneLocationManager: NSObject, CLLocationManagerDelegate, ObservableObject {
    @Published public private(set) var authorizationStatus: CLAuthorizationStatus = .notDetermined
    @Published public private(set) var lastLocation: CLLocation?

    private let manager = CLLocationManager()

    public override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        authorizationStatus = manager.authorizationStatus
    }

    public func requestPermission() {
        manager.requestWhenInUseAuthorization()
    }

    public func requestSingleFix() {
        guard authorizationStatus == .authorizedWhenInUse || authorizationStatus == .authorizedAlways else { return }
        manager.requestLocation()
    }

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        authorizationStatus = manager.authorizationStatus
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        lastLocation = locations.last
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // Non-blocking: SOS proceeds even if GPS fix fails
    }
}

public enum IosPlatformHandoffs {
    public static func openWalkingMaps(latitude: Double, longitude: Double) {
        #if canImport(UIKit)
        guard let url = URL(string: "http://maps.apple.com/?daddr=\(latitude),\(longitude)&dirflg=w") else { return }
        UIApplication.shared.open(url)
        #endif
    }

    public static func openDialer(phoneNumber: String) {
        #if canImport(UIKit)
        let cleaned = phoneNumber.filter { !$0.isWhitespace }
        guard !cleaned.isEmpty, let url = URL(string: "tel://\(cleaned)") else { return }
        UIApplication.shared.open(url)
        #endif
    }
}

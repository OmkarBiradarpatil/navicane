import Foundation

public struct AuthSession: Codable {
    public let accessToken: String
    public let refreshToken: String?
    public let userId: String
    public let email: String
    public let fullName: String
    public let role: String
}

public struct SosDispatchResult {
    public let success: BooleanLiteralType
    public let sessionId: String?
    public let alreadyStopped: Bool
    public let error: String?
}

/**
 * Production-grade HTTP API client for NAVICANE iOS Companion App.
 * Bridges native CoreBluetooth/CoreLocation events with FastAPI backend.
 * Zero third-party dependencies (uses Foundation URLSession and Codable).
 */
public final class NavicaneApiClient: ObservableObject {
    @Published public private(set) var currentSession: AuthSession?
    @Published public var baseUrl: String

    private let session: URLSession

    public init(baseUrl: String = "http://localhost:8000", session: URLSession = .shared) {
        self.baseUrl = baseUrl
        self.session = session
    }

    private func createRequest(path: String, method: String, authBearer: Bool = true) -> URLRequest? {
        let cleanBase = baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let url = URL(string: "\(cleanBase)\(path)") else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("application/json", forHTTPHeaderField: "Accept")

        if authBearer, let token = currentSession?.accessToken {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return req
    }

    public func login(email: String, pass: String) async throws -> AuthSession {
        guard var req = createRequest(path: "/api/v1/auth/login", method: "POST", authBearer: false) else {
            throw URLError(.badURL)
        }
        let body: [String: Any] = ["email": email, "password": pass]
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (data, response) = try await session.data(for: req)
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }

        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
        let token = json["token"] as? String ?? ""
        let refresh = json["refresh_token"] as? String
        let u = json["user"] as? [String: Any] ?? [:]

        let auth = AuthSession(
            accessToken: token,
            refreshToken: refresh,
            userId: u["id"] as? String ?? "",
            email: u["email"] as? String ?? "",
            fullName: u["full_name"] as? String ?? "",
            role: u["role"] as? String ?? "user"
        )
        DispatchQueue.main.async {
            self.currentSession = auth
        }
        return auth
    }

    public func createSos(eventId: String, latitude: Double?, longitude: Double?, deviceId: String? = nil) async throws -> String {
        guard var req = createRequest(path: "/api/v1/sos", method: "POST") else {
            throw URLError(.badURL)
        }

        var body: [String: Any] = [
            "trigger_source": "hardware_button",
            "idempotency_key": eventId
        ]
        if let d = deviceId, !d.isEmpty {
            body["device_id"] = d
        }
        if let lat = latitude, let lng = longitude {
            let isoFormatter = ISO8601DateFormatter()
            body["location"] = [
                "latitude": lat,
                "longitude": lng,
                "accuracy_meters": 10.0,
                "captured_at": isoFormatter.string(from: Date()),
                "source": "phone_gps"
            ]
        }
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (data, response) = try await session.data(for: req)
        guard let http = response as? HTTPURLResponse, (200...201).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }

        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
        let sess = json["session"] as? [String: Any] ?? [:]
        guard let sessionId = sess["id"] as? String else {
            throw URLError(.cannotParseResponse)
        }
        return sessionId
    }

    public func stopSos(sessionId: String, reason: String = "User marked safe") async throws -> Bool {
        guard var req = createRequest(path: "/api/v1/sos/\(sessionId)/stop", method: "POST") else {
            throw URLError(.badURL)
        }
        let body: [String: Any] = ["reason": reason]
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (_, response) = try await session.data(for: req)
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        return (200...299).contains(http.statusCode)
    }
}

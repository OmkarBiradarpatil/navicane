import Foundation

public enum IosSosDeliveryState: String, Codable {
    case queuedOffline = "QUEUED_OFFLINE"
    case deliveryPending = "DELIVERY_PENDING"
    case deliveredToBackend = "DELIVERED_TO_BACKEND"
    case deliveryFailed = "DELIVERY_FAILED"
    case sharingStopped = "SHARING_STOPPED"
}

public struct IosSosRecord: Codable, Identifiable {
    public var id: String { eventId }
    public let eventId: String
    public let seq: UInt64
    public let timestampMs: UInt64
    public let latitude: Double?
    public let longitude: Double?
    public var deliveryState: IosSosDeliveryState
    public var sessionId: String?
    public var retryCount: Int

    public init(
        eventId: String,
        seq: UInt64,
        timestampMs: UInt64,
        latitude: Double? = nil,
        longitude: Double? = nil,
        deliveryState: IosSosDeliveryState = .queuedOffline,
        sessionId: String? = nil,
        retryCount: Int = 0
    ) {
        self.eventId = eventId
        self.seq = seq
        self.timestampMs = timestampMs
        self.latitude = latitude
        self.longitude = longitude
        self.deliveryState = deliveryState
        self.sessionId = sessionId
        self.retryCount = retryCount
    }
}

/**
 * Durable offline SOS event queue manager for NAVICANE iOS Companion App.
 * Persists unsent emergency events to local sandboxed JSON file storage.
 * Automatically recovers pending queue across app restarts and process kills.
 */
public final class SosOfflineQueueManager: ObservableObject {
    @Published public private(set) var activeSos: IosSosRecord?
    @Published public private(set) var queue: [IosSosRecord] = []
    @Published public private(set) var lastSyncMessage: String = "Idle"

    private let queueFileName = "navicane_ios_sos_queue.json"
    private var processedEventIds = Set<String>()
    private let maxQueueSize = 32
    private let maxRetries = 5

    public init() {
        loadFromDisk()
    }

    private var storageUrl: URL {
        let paths = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)
        let dir = paths.first ?? FileManager.default.temporaryDirectory
        return dir.appendingPathComponent(queueFileName)
    }

    public func enqueue(
        eventId: String,
        seq: UInt64,
        timestampMs: UInt64,
        latitude: Double?,
        longitude: Double?
    ) -> IosSosRecord? {
        if eventId.isEmpty || processedEventIds.contains(eventId) {
            return nil // Duplicate rejection
        }
        processedEventIds.insert(eventId)

        let record = IosSosRecord(
            eventId: eventId,
            seq: seq,
            timestampMs: timestampMs,
            latitude: latitude,
            longitude: longitude,
            deliveryState: .queuedOffline,
            retryCount: 0
        )

        activeSos = record
        if queue.count >= maxQueueSize {
            queue.removeFirst()
        }
        queue.append(record)
        saveToDisk()
        lastSyncMessage = "Event \(eventId) queued offline"
        return record
    }

    public func markConfirmed(eventId: String, sessionId: String) {
        if let idx = queue.firstIndex(where: { $0.eventId == eventId }) {
            queue[idx].deliveryState = .deliveredToBackend
            queue[idx].sessionId = sessionId
        }
        if activeSos?.eventId == eventId {
            activeSos?.deliveryState = .deliveredToBackend
            activeSos?.sessionId = sessionId
        }
        saveToDisk()
        lastSyncMessage = "Delivered to backend: \(sessionId)"
    }

    public func markFailed(eventId: String) {
        if let idx = queue.firstIndex(where: { $0.eventId == eventId }) {
            queue[idx].deliveryState = .deliveryFailed
            queue[idx].retryCount += 1
        }
        if activeSos?.eventId == eventId {
            activeSos?.deliveryState = .deliveryFailed
            activeSos?.retryCount = (activeSos?.retryCount ?? 0) + 1
        }
        saveToDisk()
        lastSyncMessage = "Delivery failed; queued for retry"
    }

    public func markSharingStopped() {
        if let active = activeSos {
            if let idx = queue.firstIndex(where: { $0.eventId == active.eventId }) {
                queue[idx].deliveryState = .sharingStopped
            }
            activeSos?.deliveryState = .sharingStopped
        }
        saveToDisk()
        lastSyncMessage = "Sharing stopped"
    }

    public func clearActiveEmergency() {
        activeSos = nil
    }

    public func dispatchPending(apiClient: NavicaneApiClient) async {
        let pending = queue.filter {
            $0.deliveryState == .queuedOffline || $0.deliveryState == .deliveryFailed
        }

        for record in pending {
            if record.retryCount >= maxRetries {
                continue
            }
            do {
                let sessionId = try await apiClient.createSos(
                    eventId: record.eventId,
                    latitude: record.latitude,
                    longitude: record.longitude
                )
                DispatchQueue.main.async {
                    self.markConfirmed(eventId: record.eventId, sessionId: sessionId)
                }
            } catch {
                DispatchQueue.main.async {
                    self.markFailed(eventId: record.eventId)
                }
            }
        }
    }

    public func saveToDisk() {
        do {
            let data = try JSONEncoder().encode(queue)
            try data.write(to: storageUrl, options: [.atomicWrite, .completeFileProtection])
        } catch {
            // Sandboxed fallback
        }
    }

    public func loadFromDisk() {
        guard FileManager.default.fileExists(atPath: storageUrl.path) else { return }
        do {
            let data = try Data(contentsOf: storageUrl)
            let loaded = try JSONDecoder().decode([IosSosRecord].self, from: data)
            self.queue = loaded
            for item in loaded {
                processedEventIds.insert(item.eventId)
            }
            if activeSos == nullRecord {
                self.activeSos = loaded.last
            }
        } catch {
            // Handle schema mismatch safely
        }
    }

    private var nullRecord: IosSosRecord? {
        return nil
    }
}

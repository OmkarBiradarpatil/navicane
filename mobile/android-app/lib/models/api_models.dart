class UserOut {
  const UserOut({
    required this.id,
    required this.email,
    required this.role,
    required this.fullName,
    required this.accountStatus,
  });

  factory UserOut.fromJson(Map<String, dynamic> json) => UserOut(
        id: json['id'] as String,
        email: json['email'] as String,
        role: json['role'] as String,
        fullName: (json['full_name'] as String?) ?? '',
        accountStatus: (json['account_status'] as String?) ?? 'active',
      );

  final String id;
  final String email;
  final String role;
  final String fullName;
  final String accountStatus;
}

class AuthOut {
  const AuthOut({
    required this.token,
    this.refreshToken,
    required this.user,
  });

  factory AuthOut.fromJson(Map<String, dynamic> json) => AuthOut(
        token: json['token'] as String,
        refreshToken: json['refresh_token'] as String?,
        user: UserOut.fromJson(json['user'] as Map<String, dynamic>),
      );

  final String token;
  final String? refreshToken;
  final UserOut user;
}

class DeviceOut {
  const DeviceOut({
    required this.id,
    required this.ownerUserId,
    required this.deviceIdentifier,
    required this.label,
    required this.pairingStatus,
    this.firmwareVersion,
    this.lastSeenAt,
    required this.createdAt,
  });

  factory DeviceOut.fromJson(Map<String, dynamic> json) => DeviceOut(
        id: json['id'] as String,
        ownerUserId: json['owner_user_id'] as String,
        deviceIdentifier: json['device_identifier'] as String,
        label: json['label'] as String,
        pairingStatus: json['pairing_status'] as String,
        firmwareVersion: json['firmware_version'] as String?,
        lastSeenAt: json['last_seen_at'] != null
            ? DateTime.tryParse(json['last_seen_at'] as String)
            : null,
        createdAt: DateTime.parse(json['created_at'] as String),
      );

  final String id;
  final String ownerUserId;
  final String deviceIdentifier;
  final String label;
  final String pairingStatus;
  final String? firmwareVersion;
  final DateTime? lastSeenAt;
  final DateTime createdAt;
}

class DeviceEventOut {
  const DeviceEventOut({
    required this.ok,
    required this.deviceId,
    required this.eventType,
    required this.seq,
    required this.duplicate,
    required this.message,
  });

  factory DeviceEventOut.fromJson(Map<String, dynamic> json) => DeviceEventOut(
        ok: json['ok'] as bool,
        deviceId: json['device_id'] as String,
        eventType: json['event_type'] as String,
        seq: (json['seq'] as num).toInt(),
        duplicate: (json['duplicate'] as bool?) ?? false,
        message: json['message'] as String,
      );

  final bool ok;
  final String deviceId;
  final String eventType;
  final int seq;
  final bool duplicate;
  final String message;
}

class LocationIn {
  const LocationIn({
    required this.latitude,
    required this.longitude,
    this.accuracyMeters,
    this.capturedAt,
    this.source = 'phone_gps',
  });

  Map<String, dynamic> toJson() => {
        'latitude': latitude,
        'longitude': longitude,
        if (accuracyMeters != null) 'accuracy_meters': accuracyMeters,
        if (capturedAt != null) 'captured_at': capturedAt!.toUtc().toIso8601String(),
        'source': source,
      };

  final double latitude;
  final double longitude;
  final double? accuracyMeters;
  final DateTime? capturedAt;
  final String source;
}

class LocationOut {
  const LocationOut({
    required this.id,
    required this.sessionId,
    this.latitude,
    this.longitude,
    this.accuracyMeters,
    this.capturedAt,
    required this.receivedAt,
    required this.source,
    required this.freshness,
  });

  factory LocationOut.fromJson(Map<String, dynamic> json) => LocationOut(
        id: json['id'] as String,
        sessionId: json['session_id'] as String,
        latitude: (json['latitude'] as num?)?.toDouble(),
        longitude: (json['longitude'] as num?)?.toDouble(),
        accuracyMeters: (json['accuracy_meters'] as num?)?.toDouble(),
        capturedAt: json['captured_at'] != null
            ? DateTime.tryParse(json['captured_at'] as String)
            : null,
        receivedAt: DateTime.parse(json['received_at'] as String),
        source: json['source'] as String,
        freshness: json['freshness'] as String,
      );

  final String id;
  final String sessionId;
  final double? latitude;
  final double? longitude;
  final double? accuracyMeters;
  final DateTime? capturedAt;
  final DateTime receivedAt;
  final String source;
  final String freshness;
}

class SosCreateIn {
  const SosCreateIn({
    this.deviceId,
    this.triggerSource = 'app',
    this.idempotencyKey,
    this.location,
  });

  Map<String, dynamic> toJson() => {
        if (deviceId != null) 'device_id': deviceId,
        'trigger_source': triggerSource,
        if (idempotencyKey != null) 'idempotency_key': idempotencyKey,
        if (location != null) 'location': location!.toJson(),
      };

  final String? deviceId;
  final String triggerSource;
  final String? idempotencyKey;
  final LocationIn? location;
}

class SosSessionOut {
  const SosSessionOut({
    required this.id,
    required this.userId,
    this.deviceId,
    required this.triggerSource,
    required this.emergencyStatus,
    required this.sharingStatus,
    required this.locationAvailability,
    required this.startedAt,
    this.stoppedAt,
    this.nextUpdateAt,
  });

  factory SosSessionOut.fromJson(Map<String, dynamic> json) => SosSessionOut(
        id: json['id'] as String,
        userId: json['user_id'] as String,
        deviceId: json['device_id'] as String?,
        triggerSource: json['trigger_source'] as String,
        emergencyStatus: json['emergency_status'] as String,
        sharingStatus: json['sharing_status'] as String,
        locationAvailability: json['location_availability'] as String,
        startedAt: DateTime.parse(json['started_at'] as String),
        stoppedAt: json['stopped_at'] != null
            ? DateTime.tryParse(json['stopped_at'] as String)
            : null,
        nextUpdateAt: json['next_update_at'] != null
            ? DateTime.tryParse(json['next_update_at'] as String)
            : null,
      );

  bool get isSharingActive => sharingStatus.toUpperCase() == 'ACTIVE';
  bool get isEmergencyActive => emergencyStatus.toUpperCase() == 'ACTIVE';

  final String id;
  final String userId;
  final String? deviceId;
  final String triggerSource;
  final String emergencyStatus;
  final String sharingStatus;
  final String locationAvailability;
  final DateTime startedAt;
  final DateTime? stoppedAt;
  final DateTime? nextUpdateAt;
}

class SosCreateOut {
  const SosCreateOut({required this.created, required this.session});

  factory SosCreateOut.fromJson(Map<String, dynamic> json) => SosCreateOut(
        created: json['created'] as bool,
        session: SosSessionOut.fromJson(json['session'] as Map<String, dynamic>),
      );

  final bool created;
  final SosSessionOut session;
}

class SosStopOut {
  const SosStopOut({required this.alreadyStopped, required this.session});

  factory SosStopOut.fromJson(Map<String, dynamic> json) => SosStopOut(
        alreadyStopped: json['already_stopped'] as bool,
        session: SosSessionOut.fromJson(json['session'] as Map<String, dynamic>),
      );

  final bool alreadyStopped;
  final SosSessionOut session;
}

class DeliveryOut {
  const DeliveryOut({
    required this.id,
    required this.sessionId,
    this.caregiverUserId,
    required this.channel,
    required this.messageType,
    required this.status,
    required this.attemptCount,
    this.errorCategory,
    this.lastError,
  });

  factory DeliveryOut.fromJson(Map<String, dynamic> json) => DeliveryOut(
        id: json['id'] as String,
        sessionId: json['session_id'] as String,
        caregiverUserId: json['caregiver_user_id'] as String?,
        channel: json['channel'] as String,
        messageType: json['message_type'] as String,
        status: json['status'] as String,
        attemptCount: (json['attempt_count'] as num).toInt(),
        errorCategory: json['error_category'] as String?,
        lastError: json['last_error'] as String?,
      );

  final String id;
  final String sessionId;
  final String? caregiverUserId;
  final String channel;
  final String messageType;
  final String status;
  final int attemptCount;
  final String? errorCategory;
  final String? lastError;
}

class CaregiverSummary {
  const CaregiverSummary({
    required this.linkId,
    required this.caregiverId,
    required this.email,
    required this.fullName,
    required this.telegramStatus,
    this.telegramUsername,
  });

  factory CaregiverSummary.fromJson(Map<String, dynamic> json) => CaregiverSummary(
        linkId: json['link_id'] as String,
        caregiverId: json['caregiver_id'] as String,
        email: json['email'] as String,
        fullName: (json['full_name'] as String?) ?? '',
        telegramStatus: json['telegram_status'] as String,
        telegramUsername: json['telegram_username'] as String?,
      );

  final String linkId;
  final String caregiverId;
  final String email;
  final String fullName;
  final String telegramStatus;
  final String? telegramUsername;
}

class TelegramLinkOut {
  const TelegramLinkOut({
    required this.relationshipId,
    required this.linkingCode,
    required this.status,
    required this.expiresAt,
    this.deepLink,
  });

  factory TelegramLinkOut.fromJson(Map<String, dynamic> json) => TelegramLinkOut(
        relationshipId: json['relationship_id'] as String,
        linkingCode: json['linking_code'] as String,
        status: json['status'] as String,
        expiresAt: DateTime.parse(json['expires_at'] as String),
        deepLink: json['deep_link'] as String?,
      );

  final String relationshipId;
  final String linkingCode;
  final String status;
  final DateTime expiresAt;
  final String? deepLink;
}

class DeviceProvisionOut {
  const DeviceProvisionOut({
    required this.token,
    required this.refreshToken,
    required this.user,
    required this.device,
    this.deviceSecret,
  });

  factory DeviceProvisionOut.fromJson(Map<String, dynamic> json) =>
      DeviceProvisionOut(
        token: json['token'] as String,
        refreshToken: json['refresh_token'] as String,
        user: UserOut.fromJson(json['user'] as Map<String, dynamic>),
        device: DeviceOut.fromJson(json['device'] as Map<String, dynamic>),
        deviceSecret: json['device_secret'] as String?,
      );

  final String token;
  final String refreshToken;
  final UserOut user;
  final DeviceOut device;
  final String? deviceSecret;
}

class EmergencyProfile {
  const EmergencyProfile({
    required this.fullName,
    required this.bloodGroup,
    required this.primaryContactName,
    required this.primaryContactPhone,
    this.secondaryContactName,
    this.secondaryContactPhone,
    this.medicalNotes,
    this.caregiverNotes,
    this.id,
    this.userId,
    this.updatedAt,
  });

  factory EmergencyProfile.fromJson(Map<String, dynamic> json) =>
      EmergencyProfile(
        id: json['id'] as String?,
        userId: json['user_id'] as String?,
        fullName: (json['full_name'] as String?) ?? '',
        bloodGroup: (json['blood_group'] as String?) ?? 'Unknown',
        primaryContactName: (json['primary_contact_name'] as String?) ?? '',
        primaryContactPhone: (json['primary_contact_phone'] as String?) ?? '',
        secondaryContactName: json['secondary_contact_name'] as String?,
        secondaryContactPhone: json['secondary_contact_phone'] as String?,
        medicalNotes: json['medical_notes'] as String?,
        caregiverNotes: json['caregiver_notes'] as String?,
        updatedAt: json['updated_at'] != null
            ? DateTime.tryParse(json['updated_at'] as String)
            : null,
      );

  Map<String, dynamic> toJson() => {
        'full_name': fullName.trim(),
        'blood_group': bloodGroup.trim(),
        'primary_contact_name': primaryContactName.trim(),
        'primary_contact_phone': primaryContactPhone.trim(),
        if (secondaryContactName != null &&
            secondaryContactName!.trim().isNotEmpty)
          'secondary_contact_name': secondaryContactName!.trim(),
        if (secondaryContactPhone != null &&
            secondaryContactPhone!.trim().isNotEmpty)
          'secondary_contact_phone': secondaryContactPhone!.trim(),
        if (medicalNotes != null && medicalNotes!.trim().isNotEmpty)
          'medical_notes': medicalNotes!.trim(),
        if (caregiverNotes != null && caregiverNotes!.trim().isNotEmpty)
          'caregiver_notes': caregiverNotes!.trim(),
      };

  final String? id;
  final String? userId;
  final String fullName;
  final String bloodGroup;
  final String primaryContactName;
  final String primaryContactPhone;
  final String? secondaryContactName;
  final String? secondaryContactPhone;
  final String? medicalNotes;
  final String? caregiverNotes;
  final DateTime? updatedAt;
}

class PendingInvitationItem {
  const PendingInvitationItem({
    required this.id,
    required this.caregiverEmail,
    required this.inviteCode,
    required this.status,
    required this.expiresAt,
  });

  factory PendingInvitationItem.fromJson(Map<String, dynamic> json) =>
      PendingInvitationItem(
        id: json['id'] as String,
        caregiverEmail: (json['caregiver_email'] as String?) ?? '',
        inviteCode: (json['invite_code'] as String?) ?? '',
        status: (json['status'] as String?) ?? 'pending',
        expiresAt: DateTime.parse(json['expires_at'] as String),
      );

  final String id;
  final String caregiverEmail;
  final String inviteCode;
  final String status;
  final DateTime expiresAt;
}

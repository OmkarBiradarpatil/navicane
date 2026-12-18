import 'dart:convert';

import 'package:http/http.dart' as http;

/// Sends JSON API requests using the HTTP verbs supported by NAVICANE's API.
///
/// Centralizing the verb dispatch keeps client behavior consistent and makes
/// the request method independently testable.
class ApiHttpTransport {
  ApiHttpTransport._();

  static Future<http.Response> send({
    required http.Client client,
    required String method,
    required Uri uri,
    required Map<String, String> headers,
    Map<String, dynamic>? body,
    required Duration timeout,
  }) {
    final verb = method.trim().toUpperCase();
    final encodedBody = body == null ? null : jsonEncode(body);

    late final Future<http.Response> request;
    switch (verb) {
      case 'GET':
        request = client.get(uri, headers: headers);
        break;
      case 'POST':
        request = client.post(uri, headers: headers, body: encodedBody);
        break;
      case 'PUT':
        request = client.put(uri, headers: headers, body: encodedBody);
        break;
      case 'PATCH':
        request = client.patch(uri, headers: headers, body: encodedBody);
        break;
      case 'DELETE':
        request = client.delete(uri, headers: headers, body: encodedBody);
        break;
      default:
        throw ArgumentError.value(method, 'method', 'Unsupported HTTP method');
    }

    return request.timeout(timeout);
  }
}

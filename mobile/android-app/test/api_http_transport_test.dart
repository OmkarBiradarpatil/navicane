import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:navicane_android/services/api_http_transport.dart';

void main() {
  group('ApiHttpTransport', () {
    test('sends PUT requests with JSON body and authorization headers', () async {
      http.Request? capturedRequest;
      final client = MockClient((request) async {
        capturedRequest = request;
        return http.Response(
          jsonEncode({'saved': true}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });

      final response = await ApiHttpTransport.send(
        client: client,
        method: 'PUT',
        uri: Uri.parse('https://api.example.test/api/v1/profile/emergency'),
        headers: const {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer test-token',
        },
        body: const {
          'full_name': 'NAVICANE User',
          'blood_group': 'O+',
        },
        timeout: const Duration(seconds: 2),
      );

      expect(response.statusCode, 200);
      expect(capturedRequest, isNotNull);
      expect(capturedRequest!.method, 'PUT');
      expect(
        capturedRequest!.headers['authorization'],
        'Bearer test-token',
      );
      expect(
        jsonDecode(capturedRequest!.body),
        equals({
          'full_name': 'NAVICANE User',
          'blood_group': 'O+',
        }),
      );
      client.close();
    });


    test('sends refresh-token revocation payload as JSON on POST', () async {
      http.Request? capturedRequest;
      final client = MockClient((request) async {
        capturedRequest = request;
        return http.Response(
          jsonEncode({'ok': true}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });

      final response = await ApiHttpTransport.send(
        client: client,
        method: 'POST',
        uri: Uri.parse('https://api.example.test/api/v1/auth/logout'),
        headers: const {'Content-Type': 'application/json'},
        body: const {'refresh_token': 'refresh-token-for-test'},
        timeout: const Duration(seconds: 2),
      );

      expect(response.statusCode, 200);
      expect(capturedRequest, isNotNull);
      expect(capturedRequest!.method, 'POST');
      expect(
        jsonDecode(capturedRequest!.body),
        equals({'refresh_token': 'refresh-token-for-test'}),
      );
      client.close();
    });

    test('rejects unsupported HTTP methods explicitly', () {
      final client = MockClient((_) async => http.Response('', 200));

      expect(
        () => ApiHttpTransport.send(
          client: client,
          method: 'TRACE',
          uri: Uri.parse('https://api.example.test/'),
          headers: const {},
          timeout: const Duration(seconds: 2),
        ),
        throwsArgumentError,
      );
      client.close();
    });
  });
}

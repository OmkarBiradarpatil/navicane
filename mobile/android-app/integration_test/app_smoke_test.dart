import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:navicane_android/app/navicane_app.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('NAVICANE app boots cleanly in foreground mode', (tester) async {
    await tester.pumpWidget(const NavicaneApp());
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('NAVICANE'), findsWidgets);
  });
}

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:telesales_monitor/models/lead_model.dart';
import 'package:telesales_monitor/providers/tele_provider.dart';
import 'package:telesales_monitor/services/callback_reminders.dart';
import 'package:telesales_monitor/services/lead_outbox.dart';
import 'package:telesales_monitor/widgets/lead_detail_sheet.dart';
import 'package:telesales_monitor/widgets/top_header.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('com.askeva.telesales/telephony');
  final calls = <MethodCall>[];

  setUp(() {
    calls.clear();
    SharedPreferences.setMockInitialValues({});
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
      channel,
      (MethodCall c) async {
        calls.add(c);
        if (c.method.contains('CallbackReminder')) return true;
        return null;
      },
    );
  });

  test('OutboxEntry round-trips reminderAt, clearReminder, and reminderReason', () {
    final when = DateTime(2026, 12, 20, 15, 30);
    final entry = OutboxEntry.leadUpdate(
      leadId: 'lead_123',
      phone: '9944446953',
      status: 'followUp',
      notes: 'Call after lunch',
      reminderAt: when,
      reminderReason: 'Confirm revised quote',
    );
    final decoded = decodeOutbox(encodeOutbox({entry.key: entry}), now: DateTime.now());
    final restored = decoded['lead_123']!;
    expect(restored.reminderAtMs, when.millisecondsSinceEpoch);
    expect(restored.reminderReason, 'Confirm revised quote');
    expect(restored.clearReminder, isFalse);

    final cleared = restored.mergedWith(OutboxEntry.leadUpdate(
      leadId: 'lead_123',
      phone: '9944446953',
      clearReminder: true,
    ));
    expect(cleared.clearReminder, isTrue);
    expect(cleared.reminderAtMs, isNull);
  });

  test('CallbackReminders builds lead reminder id, title, and body with client, date, reason', () {
    expect(CallbackReminders.leadReminderIdFor(leadId: 'lead_42', phone: '9944446953'), 'lead_lead_42');
    expect(CallbackReminders.leadTitleFor(name: 'Sivakumar A', phone: '9944446953'), 'Lead Reminder: Sivakumar A');
    expect(
      CallbackReminders.leadBodyFor(
        clientName: 'Sivakumar A',
        dateLabel: '20 Dec, 5:30 PM',
        reason: 'Follow-up pricing',
      ),
      'Client: Sivakumar A · Date: 20 Dec, 5:30 PM · Reason: Follow-up pricing',
    );
  });

  testWidgets('LeadDetailSheet renders reminder date picker, agent badge, and schedules reminder on save', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.0;
    addTearDown(tester.view.reset);

    final tele = TeleProvider();
    await tester.pump(const Duration(milliseconds: 50));
    final future = DateTime.now().add(const Duration(days: 2));
    tele.debugSetLeads([
      LeadModel(
        id: 'local_99',
        name: 'SIVAKUMAR A',
        phone: '+919944446953',
        status: LeadStatus.followUp,
        attempts: 1,
        dateAdded: DateTime.now(),
        lastCallDate: DateTime.now(),
        note: 'Pricing follow-up',
        assignedTo: 'Kabilan',
        assignedCallerId: 'caller_1',
        reminderAt: future,
        reminderReason: 'Pricing follow-up',
      ),
    ]);

    await tester.pumpWidget(ChangeNotifierProvider<TeleProvider>.value(
      value: tele,
      child: MaterialApp(
        home: Scaffold(
          body: LeadDetailSheet(
            leadData: {
              'id': 'local_99',
              'name': 'SIVAKUMAR A',
              'phone': '+919944446953',
              'status': 'Follow up',
              'note': 'Pricing follow-up',
              'assignedTo': 'Kabilan',
              'reminderAt': future,
              'reminderReason': 'Pricing follow-up',
            },
          ),
        ),
      ),
    ));
    await tester.pump();

    expect(find.text('REMINDER DATE & TIME'), findsOneWidget);
    expect(find.text('AGENT: KABILAN'), findsOneWidget);
    expect(find.text('CHANGE'), findsOneWidget);

    calls.clear();
    await tester.tap(find.text('SAVE LEAD STATUS →'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));

    final scheduled = calls.where((c) => c.method == 'scheduleCallbackReminder').toList();
    expect(scheduled.length, 1);
    final args = Map<String, dynamic>.from(scheduled.single.arguments as Map);
    expect(args['title'], 'Lead Reminder: SIVAKUMAR A');
    expect(args['body'].toString(), contains('Client: SIVAKUMAR A'));
    expect(args['body'].toString(), contains('Reason: Pricing follow-up'));

    await tester.pumpWidget(const SizedBox());
    tele.dispose();
    await tester.pump(const Duration(seconds: 1));
  });

  testWidgets('TopHeader shows notification bell for both Caller and Team Leader', (tester) async {
    final tele = TeleProvider();
    await tester.pump(const Duration(milliseconds: 50));

    await tester.pumpWidget(ChangeNotifierProvider<TeleProvider>.value(
      value: tele,
      child: const MaterialApp(
        home: Scaffold(
          body: TopHeader(title: 'DASHBOARD', userName: 'PRAVEEN'),
        ),
      ),
    ));
    expect(find.byIcon(Icons.notifications_outlined), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
    tele.dispose();
    await tester.pump(const Duration(seconds: 1));
  });
}

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../theme/app_theme.dart';
import 'neo_button.dart';
import '../providers/tele_provider.dart';
import '../models/lead_model.dart';
import '../services/lead_outbox.dart';

class LeadDetailSheet extends StatefulWidget {
  final Map<String, dynamic> leadData;

  const LeadDetailSheet({
    super.key,
    required this.leadData,
  });

  static void show(BuildContext context, Map<String, dynamic> leadData) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => LeadDetailSheet(leadData: leadData),
    );
  }

  @override
  State<LeadDetailSheet> createState() => _LeadDetailSheetState();
}

class _LeadDetailSheetState extends State<LeadDetailSheet> {
  late String _selectedStatus;
  late String _initialStatus;
  late TextEditingController _noteCtrl;
  DateTime? _reminderAt;
  DateTime? _initialReminderAt;
  bool _saving = false;

  final List<String> _statuses = [
    'NEW',
    'INTERESTED',
    'FOLLOW-UP',
    'CONVERTED',
    'NOT INTERESTED',
    'BOOK DEMO',
    'DEMO RESCHEDULE',
    'DEMO DONE',
  ];

  @override
  void initState() {
    super.initState();
    final rawStatus = widget.leadData['status'] as String? ?? 'NEW';
    _selectedStatus = _normalizeChipStatus(rawStatus);
    _initialStatus = _selectedStatus;
    final existingNote = widget.leadData['note'] as String? ?? '';
    final existingReason = widget.leadData['reminderReason'] as String? ?? '';
    _noteCtrl = TextEditingController(
      text: existingNote.isNotEmpty ? existingNote : existingReason,
    );
    final rawReminder = widget.leadData['reminderAt'];
    if (rawReminder is DateTime) {
      _reminderAt = rawReminder;
    } else if (rawReminder is String && rawReminder.isNotEmpty) {
      _reminderAt = DateTime.tryParse(rawReminder)?.toLocal();
    }
    _initialReminderAt = _reminderAt;
  }

  String _normalizeChipStatus(String raw) {
    final norm = raw.toUpperCase().replaceAll(RegExp(r'[\s_-]'), '');
    switch (norm) {
      case 'NEW':
      case 'NEWLEAD':
        return 'NEW';
      case 'INTERESTED':
        return 'INTERESTED';
      case 'FOLLOWUP':
        return 'FOLLOW-UP';
      case 'CONVERTED':
      case 'WON':
        return 'CONVERTED';
      case 'NOTINTERESTED':
      case 'LOST':
        return 'NOT INTERESTED';
      case 'BOOKDEMO':
        return 'BOOK DEMO';
      case 'DEMORESCHEDULE':
        return 'DEMO RESCHEDULE';
      case 'DEMODONE':
        return 'DEMO DONE';
      default:
        return _statuses.contains(raw.toUpperCase()) ? raw.toUpperCase() : raw.toUpperCase();
    }
  }

  Future<void> _pickReminderDateTime() async {
    final now = DateTime.now();
    final base = _reminderAt != null && _reminderAt!.isAfter(now)
        ? _reminderAt!
        : now;
    final pickedDate = await showDatePicker(
      context: context,
      initialDate: DateTime(base.year, base.month, base.day),
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: now.add(const Duration(days: 365)),
      builder: (c, child) => Theme(
        data: Theme.of(c).copyWith(
          colorScheme: const ColorScheme.light(
            primary: AppTheme.ink900,
            onPrimary: AppTheme.limeYellow,
            surface: AppTheme.paper,
            onSurface: AppTheme.ink900,
          ),
        ),
        child: child!,
      ),
    );
    if (pickedDate == null || !mounted) return;

    final defaultTime = _reminderAt != null
        ? TimeOfDay.fromDateTime(_reminderAt!)
        : TimeOfDay.fromDateTime(now.add(const Duration(hours: 1)));
    final pickedTime = await showTimePicker(
      context: context,
      initialTime: defaultTime,
      builder: (c, child) => Theme(
        data: Theme.of(c).copyWith(
          colorScheme: const ColorScheme.light(
            primary: AppTheme.ink900,
            onPrimary: AppTheme.limeYellow,
            surface: AppTheme.paper,
            onSurface: AppTheme.ink900,
          ),
        ),
        child: child!,
      ),
    );
    if (pickedTime == null || !mounted) return;

    final combined = DateTime(
      pickedDate.year,
      pickedDate.month,
      pickedDate.day,
      pickedTime.hour,
      pickedTime.minute,
    );
    if (!combined.isAfter(DateTime.now())) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: AppTheme.ink900,
          content: Text(
            'Pick a future date & time for the reminder.',
            style: AppTheme.bodyBold(size: 12, color: AppTheme.limeYellow),
          ),
        ),
      );
      return;
    }
    setState(() => _reminderAt = combined);
  }

  String _formatReminderLabel(DateTime dt) {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final day = DateTime(dt.year, dt.month, dt.day);
    final timeStr = DateFormat('h:mm a').format(dt).toUpperCase();
    if (day == today) {
      return 'TODAY (${DateFormat('d MMM').format(dt).toUpperCase()}) · $timeStr';
    }
    if (day == today.add(const Duration(days: 1))) {
      return 'TOMORROW (${DateFormat('d MMM').format(dt).toUpperCase()}) · $timeStr';
    }
    return '${DateFormat('EEE, d MMM yyyy').format(dt).toUpperCase()} · $timeStr';
  }

  @override
  void dispose() {
    _noteCtrl.dispose();
    super.dispose();
  }

  LeadStatus _parseStatus(String str) {
    final norm = str.toUpperCase().replaceAll(RegExp(r'[\s_-]'), '');
    switch (norm) {
      case 'NEW':
        return LeadStatus.newLead;
      case 'INTERESTED':
        return LeadStatus.interested;
      case 'FOLLOWUP':
        return LeadStatus.followUp;
      case 'CONVERTED':
      case 'WON':
        return LeadStatus.won;
      case 'NOTINTERESTED':
      case 'LOST':
        return LeadStatus.notInterested;
      case 'BOOKDEMO':
        return LeadStatus.bookDemo;
      case 'DEMORESCHEDULE':
        return LeadStatus.demoReschedule;
      case 'DEMODONE':
        return LeadStatus.demoDone;
      case 'NOTPICKUP':
        return LeadStatus.notPickup;
      case 'BUSYONCALL':
        return LeadStatus.busyOnCall;
      case 'RENEWALFOLLOWUP':
        return LeadStatus.renewalFollowUp;
      default:
        return LeadStatus.newLead;
    }
  }

  @override
  Widget build(BuildContext context) {
    final tele = Provider.of<TeleProvider>(context, listen: false);

    final leadId = widget.leadData['id'] as String? ?? UniqueKey().toString();
    final name = (widget.leadData['name'] as String? ?? 'LEAD CLIENT').toUpperCase();
    final phone = widget.leadData['phone'] as String? ?? '';
    final assignedTo = (widget.leadData['assignedTo'] as String? ?? '').trim();

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Container(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
      decoration: const BoxDecoration(
        color: AppTheme.paper,
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Top Drag Handle
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: AppTheme.muted.withValues(alpha: 0.4),
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
            ),
            const SizedBox(height: 12),

            // Top Header: LEAD DETAILS & Close Button
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'LEAD DETAILS',
                  style: AppTheme.mono(size: 10, color: AppTheme.muted),
                ),
                GestureDetector(
                  onTap: () => Navigator.of(context).pop(),
                  child: Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: AppTheme.white,
                      shape: BoxShape.circle,
                      border: Border.all(color: AppTheme.ink900, width: 1.2),
                    ),
                    child: const Icon(Icons.close, size: 16, color: AppTheme.ink900),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 4),

            // Lead Name & Phone
            Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                Expanded(
                  child: Text(
                    name,
                    style: AppTheme.headline(size: 22, color: AppTheme.ink900),
                  ),
                ),
                if (assignedTo.isNotEmpty) ...[
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: AppTheme.limeYellow,
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: AppTheme.ink900, width: 1),
                    ),
                    child: Text(
                      'AGENT: ${assignedTo.toUpperCase()}',
                      style: AppTheme.mono(size: 8.5, color: AppTheme.ink900, weight: FontWeight.w700),
                    ),
                  ),
                ],
              ],
            ),
            const SizedBox(height: 2),
            Text(
              phone,
              style: AppTheme.mono(size: 12, color: AppTheme.ink700),
            ),
            const SizedBox(height: 16),

            // 3 Action Buttons: CALL, WHATSAPP, SMS
            Row(
              children: [
                Expanded(
                  child: NeoButton(
                    backgroundColor: AppTheme.ink900,
                    shadowColor: AppTheme.greenNeon,
                    padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
                    onTap: () {
                      Navigator.of(context).pop();
                      tele.launchCall(phone);
                    },
                    child: Center(
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(
                          'CALL',
                          style: AppTheme.label(size: 10, color: AppTheme.limeYellow),
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: NeoButton(
                    backgroundColor: AppTheme.white,
                    shadowColor: AppTheme.ink900,
                    padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
                    onTap: () {
                      Navigator.of(context).pop();
                      tele.launchWhatsApp(phone);
                    },
                    child: Center(
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(
                          'WHATSAPP',
                          style: AppTheme.label(size: 10, color: AppTheme.ink900),
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: NeoButton(
                    backgroundColor: AppTheme.white,
                    shadowColor: AppTheme.ink900,
                    padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
                    onTap: () {
                      Navigator.of(context).pop();
                      tele.launchSMS(phone);
                    },
                    child: Center(
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(
                          'SMS',
                          style: AppTheme.label(size: 10, color: AppTheme.ink900),
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),

            // Section Header: LEAD STATUS
            Row(
              children: [
                Container(width: 8, height: 8, color: AppTheme.greenNeon),
                const SizedBox(width: 8),
                Text(
                  'UPDATE LEAD STATUS',
                  style: AppTheme.label(size: 10, color: AppTheme.ink900, letterSpacing: 0.18),
                ),
              ],
            ),
            const SizedBox(height: 10),

            // Status Wrap Grid
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: _statuses.map((st) {
                final isSelected = _selectedStatus == st;
                return GestureDetector(
                  onTap: () => setState(() => _selectedStatus = st),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                    decoration: BoxDecoration(
                      color: isSelected ? AppTheme.ink900 : AppTheme.white,
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: AppTheme.ink900, width: 1.2),
                    ),
                    child: Text(
                      st,
                      style: AppTheme.label(
                        size: 9,
                        color: isSelected ? AppTheme.limeYellow : AppTheme.ink900,
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),
            const SizedBox(height: 18),

            // Section Header: REMINDER DATE & TIME
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Row(
                  children: [
                    Container(width: 8, height: 8, color: AppTheme.greenNeon),
                    const SizedBox(width: 8),
                    Text(
                      'REMINDER DATE & TIME',
                      style: AppTheme.label(size: 10, color: AppTheme.ink900, letterSpacing: 0.18),
                    ),
                  ],
                ),
                if (_reminderAt != null)
                  GestureDetector(
                    onTap: () => setState(() => _reminderAt = null),
                    child: Text(
                      'CLEAR',
                      style: AppTheme.label(size: 9, color: AppTheme.redOverdue),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 8),

            GestureDetector(
              onTap: _pickReminderDateTime,
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                decoration: BoxDecoration(
                  color: _reminderAt != null ? AppTheme.limeYellow.withValues(alpha: 0.25) : AppTheme.white,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: AppTheme.ink900, width: 1.5),
                  boxShadow: AppTheme.neoShadowSm(color: AppTheme.ink900),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.calendar_month_rounded, size: 19, color: AppTheme.ink900),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        _reminderAt != null
                            ? _formatReminderLabel(_reminderAt!)
                            : 'PICK REMINDER DATE & TIME',
                        style: AppTheme.mono(
                          size: 11,
                          color: _reminderAt != null ? AppTheme.ink900 : AppTheme.muted,
                          weight: _reminderAt != null ? FontWeight.w700 : FontWeight.w500,
                        ),
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                      decoration: BoxDecoration(
                        color: AppTheme.paper,
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(color: AppTheme.ink900, width: 1),
                      ),
                      child: Text(
                        _reminderAt != null ? 'CHANGE' : 'SET DATE',
                        style: AppTheme.label(size: 8, color: AppTheme.ink900),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 18),

            // Section Header: CALL NOTES & REMARKS
            Row(
              children: [
                Container(width: 8, height: 8, color: AppTheme.greenNeon),
                const SizedBox(width: 8),
                Text(
                  'CALL NOTES & REMARKS',
                  style: AppTheme.label(size: 10, color: AppTheme.ink900, letterSpacing: 0.18),
                ),
              ],
            ),
            const SizedBox(height: 8),

            // Notes Text Area Input
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppTheme.white,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: AppTheme.ink900, width: 1.5),
                boxShadow: AppTheme.neoShadowSm(color: AppTheme.ink900),
              ),
              child: TextField(
                controller: _noteCtrl,
                maxLines: 3,
                style: AppTheme.body(size: 12, color: AppTheme.ink900),
                decoration: const InputDecoration(
                  hintText: 'Add reason, notes or remarks for this status / reminder...',
                  hintStyle: TextStyle(color: AppTheme.muted, fontSize: 12),
                  border: InputBorder.none,
                  isDense: true,
                ),
              ),
            ),
            const SizedBox(height: 20),

            // SAVE LEAD STATUS Button
            NeoButton(
              backgroundColor: AppTheme.ink900,
              shadowColor: AppTheme.greenNeon,
              onTap: () async {
                if (_saving) return;
                setState(() => _saving = true);
                final newStatus = _parseStatus(_selectedStatus);
                final noteText = _noteCtrl.text.trim();
                final clearReminder = _initialReminderAt != null && _reminderAt == null;
                final reminderReason = _reminderAt != null
                    ? (noteText.isNotEmpty ? noteText : 'Status: $_selectedStatus')
                    : (clearReminder ? '' : null);
                var result = await tele.updateLeadStatus(
                  leadId,
                  newStatus,
                  phone: phone,
                  name: name,
                  note: noteText.isNotEmpty ? noteText : null,
                  reminderAt: _reminderAt,
                  clearReminder: clearReminder,
                  reminderReason: reminderReason,
                );
                if (noteText.isNotEmpty) {
                  result = combineSaveResults(result, await tele.addLeadNote(leadId, noteText));
                }
                if (context.mounted) {
                  Navigator.of(context).pop();
                  final statusChanged = _selectedStatus != _initialStatus;
                  final savedLabel = _reminderAt != null
                      ? (statusChanged
                          ? 'Status updated & reminder set for ${_formatReminderLabel(_reminderAt!)}'
                          : 'Reminder set for ${_formatReminderLabel(_reminderAt!)}')
                      : 'Lead status updated to $_selectedStatus';
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      backgroundColor: AppTheme.ink900,
                      content: Text(
                        // Only "updated" when the server has it; offline saves sync later
                        leadSaveMessage(result, saved: savedLabel),
                        style: AppTheme.bodyBold(size: 12, color: AppTheme.limeYellow),
                      ),
                    ),
                  );
                }
              },
              child: Center(
                child: Text(
                  _saving ? 'SAVING…' : 'SAVE LEAD STATUS →',
                  style: AppTheme.label(size: 11, color: AppTheme.limeYellow, letterSpacing: 0.14),
                ),
              ),
            ),
          ],
        ),
      ),
      ),
    );
  }
}

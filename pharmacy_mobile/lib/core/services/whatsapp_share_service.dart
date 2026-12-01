import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../models/supplier_model.dart';
import '../api/api_endpoints.dart';
import '../api/api_service.dart';
import '../constants/app_colors.dart';

/// Shared helper for launching WhatsApp / SMS directly from a mobile device
/// without requiring PC/desktop or paid Meta Cloud API setup.
class WhatsAppShareService {
  static final NumberFormat _currency = NumberFormat.currency(
    locale: 'en_IN',
    symbol: '₹',
    decimalDigits: 2,
  );

  /// Extracts a clean 10-digit Indian phone number (or returns empty string).
  static String normalizePhone10(String? raw) {
    if (raw == null) return '';
    final digits = raw.replaceAll(RegExp(r'\D'), '');
    if (digits.length < 10) return '';
    return digits.substring(digits.length - 10);
  }

  /// Formats digits for WhatsApp (`wa.me/91XXXXXXXXXX` for 10-digit Indian numbers).
  static String toWhatsAppDigits(String? raw) {
    if (raw == null) return '';
    final digits = raw.replaceAll(RegExp(r'\D'), '');
    if (digits.isEmpty) return '';
    if (digits.length == 10) return '91$digits';
    if (digits.length == 11 && digits.startsWith('0')) {
      return '91${digits.substring(1)}';
    }
    return digits;
  }

  /// Builds a clean formatted customer invoice text from a normalized bill map.
  static String buildInvoiceMessage(
    Map<String, dynamic> bill, {
    String? storeName,
  }) {
    final resolvedStore = (storeName != null && storeName.trim().isNotEmpty)
        ? storeName.trim()
        : 'DavaSetu Pharmacy';
    final billNo = bill['bill_number'] ?? bill['billNumber'] ?? 'Invoice';
    final date = bill['date'] ?? 'Today';
    final customer =
        bill['customer_name'] ?? bill['customerName'] ?? 'Walk-in Customer';
    final totalNum = (bill['total'] is num)
        ? (bill['total'] as num).toDouble()
        : (double.tryParse('${bill['total'] ?? 0}') ?? 0.0);
    final payment =
        bill['payment_mode'] ?? bill['paymentMethod'] ?? 'CASH';

    String itemsSummary = (bill['items_summary'] ?? '').toString().trim();
    if (itemsSummary.isEmpty && bill['items'] is List) {
      itemsSummary = (bill['items'] as List)
          .whereType<Map>()
          .map(
            (e) =>
                '- ${e['medicineName'] ?? e['medicine_name'] ?? 'Medicine'} x${e['quantity'] ?? 1}',
          )
          .join('\n');
    }
    if (itemsSummary.isEmpty) {
      itemsSummary = '- Pharmacy Items';
    }

    return '''
🧾 *$resolvedStore - Digital Invoice*
Bill No: $billNo
Date: $date
Customer: $customer
--------------------------------
$itemsSummary
--------------------------------
*Total Amount: ${_currency.format(totalNum)}*
Payment: $payment
--------------------------------
_Thank you for choosing $resolvedStore!_''';
  }

  /// Opens WhatsApp directly to [phone] (or WhatsApp contact picker if empty) with [message].
  static Future<bool> launchWhatsApp(
    BuildContext context, {
    String? phone,
    required String message,
  }) async {
    await Clipboard.setData(ClipboardData(text: message));

    final waDigits = toWhatsAppDigits(phone);
    final Uri waUri = waDigits.isNotEmpty
        ? Uri.parse(
            'https://wa.me/$waDigits?text=${Uri.encodeComponent(message)}',
          )
        : Uri.parse('https://wa.me/?text=${Uri.encodeComponent(message)}');

    try {
      final launched = await launchUrl(
        waUri,
        mode: LaunchMode.externalApplication,
      );
      if (!launched && context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'WhatsApp not available — message copied to clipboard.',
            ),
            backgroundColor: AppColors.warning,
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
      return launched;
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Could not open WhatsApp — message copied to clipboard.',
            ),
            backgroundColor: AppColors.warning,
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
      return false;
    }
  }

  /// Fallback for customers whose number is NOT registered on WhatsApp:
  /// opens the phone's default SMS composer with [message].
  static Future<bool> launchSms(
    BuildContext context, {
    String? phone,
    required String message,
  }) async {
    await Clipboard.setData(ClipboardData(text: message));

    final phone10 = normalizePhone10(phone);
    final cleanRaw = (phone ?? '').replaceAll(RegExp(r'[^0-9+]'), '');
    final target = phone10.isNotEmpty ? phone10 : cleanRaw;
    final Uri smsUri = Uri(
      scheme: 'sms',
      path: target,
      queryParameters: <String, String>{'body': message},
    );

    try {
      final launched = await launchUrl(
        smsUri,
        mode: LaunchMode.externalApplication,
      );
      if (!launched && context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('SMS app could not open — invoice copied.'),
            backgroundColor: AppColors.warning,
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
      return launched;
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Could not open SMS — invoice copied to clipboard.'),
            backgroundColor: AppColors.warning,
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
      return false;
    }
  }

  /// Opens a clean bottom sheet for sending a customer bill via WhatsApp or SMS,
  /// allowing the pharmacist to enter/verify the 10-digit customer mobile first.
  static Future<void> showCustomerBillShareSheet(
    BuildContext context, {
    required Map<String, dynamic> bill,
    String? storeName,
    Future<void> Function(String phone)? onAfterLaunch,
  }) async {
    final initialPhone = normalizePhone10(
      (bill['customer_phone'] ?? bill['customerPhone'] ?? '').toString(),
    );
    final phoneCtrl = TextEditingController(text: initialPhone);
    final message = buildInvoiceMessage(bill, storeName: storeName);
    final billNo = bill['bill_number'] ?? bill['billNumber'] ?? 'Invoice';

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (sheetCtx) => Padding(
        padding: EdgeInsets.fromLTRB(
          20,
          16,
          20,
          MediaQuery.of(sheetCtx).viewInsets.bottom + 22,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Icon(Icons.chat_rounded, color: Color(0xFF15803D), size: 22),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Send Bill ($billNo)',
                    style: const TextStyle(
                      fontSize: 16.5,
                      fontWeight: FontWeight.w800,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.close_rounded),
                  onPressed: () => Navigator.pop(sheetCtx),
                ),
              ],
            ),
            const SizedBox(height: 6),
            TextField(
              controller: phoneCtrl,
              keyboardType: TextInputType.phone,
              maxLength: 13,
              decoration: InputDecoration(
                labelText: 'Customer Mobile Number (10-digit)',
                hintText: 'e.g. 9876543210 (optional for WA contact picker)',
                counterText: '',
                prefixText: '+91 ',
                prefixIcon: const Icon(Icons.phone_android_rounded, size: 19),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
            ),
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFF0FDF4),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFBBF7D0)),
              ),
              child: const Text(
                '💡 Tip: If customer number is NOT active on WhatsApp, tap "Send via SMS" to send the bill directly from your SIM.',
                style: TextStyle(
                  fontSize: 11.5,
                  color: Color(0xFF166534),
                  height: 1.35,
                ),
              ),
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () async {
                      final entered = phoneCtrl.text.trim();
                      Navigator.pop(sheetCtx);
                      await launchSms(
                        context,
                        phone: entered,
                        message: message,
                      );
                      if (onAfterLaunch != null && entered.isNotEmpty) {
                        await onAfterLaunch(entered);
                      }
                    },
                    icon: const Icon(Icons.sms_outlined, size: 17),
                    label: const Text(
                      'Send via SMS',
                      style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                    ),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.primary,
                      side: const BorderSide(color: AppColors.primary),
                      padding: const EdgeInsets.symmetric(vertical: 13),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: ElevatedButton.icon(
                    onPressed: () async {
                      final entered = phoneCtrl.text.trim();
                      Navigator.pop(sheetCtx);
                      await launchWhatsApp(
                        context,
                        phone: entered,
                        message: message,
                      );
                      if (onAfterLaunch != null && entered.isNotEmpty) {
                        await onAfterLaunch(entered);
                      }
                    },
                    icon: const Icon(Icons.send_rounded, size: 17),
                    label: const Text(
                      'WhatsApp',
                      style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF15803D),
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 13),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            TextButton.icon(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: message));
                if (sheetCtx.mounted) Navigator.pop(sheetCtx);
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('Invoice text copied to clipboard!'),
                      backgroundColor: AppColors.primary,
                      behavior: SnackBarBehavior.floating,
                    ),
                  );
                }
              },
              icon: const Icon(Icons.copy_rounded, size: 15),
              label: const Text('Copy Invoice Text Only', style: TextStyle(fontSize: 12.5)),
            ),
          ],
        ),
      ),
    );
  }
}

/// Reusable Wholesaler/Distributor picker & quick WhatsApp number saver
/// for Mobile-Only users inside Shortage Book & Expiry Return sheets.
class WholesalerRecipientBar extends StatefulWidget {
  final TextEditingController phoneController;
  final TextEditingController nameController;

  const WholesalerRecipientBar({
    super.key,
    required this.phoneController,
    required this.nameController,
  });

  @override
  State<WholesalerRecipientBar> createState() => _WholesalerRecipientBarState();
}

class _WholesalerRecipientBarState extends State<WholesalerRecipientBar> {
  List<SupplierModel> _suppliers = [];
  bool _loading = true;
  bool _savingSupplier = false;
  int? _selectedSupplierId;

  @override
  void initState() {
    super.initState();
    _loadSuppliers();
  }

  Future<void> _loadSuppliers() async {
    try {
      final res = await ApiService.get(ApiEndpoints.suppliers);
      if (!mounted) return;
      if (res.success && res.data != null) {
        final rawList = res.data is List
            ? res.data as List
            : (res.data is Map && res.data['suppliers'] is List)
                ? res.data['suppliers'] as List
                : <dynamic>[];
        final parsed = rawList
            .whereType<Map>()
            .map((e) => SupplierModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        setState(() {
          _suppliers = parsed;
          _loading = false;
        });
        return;
      }
    } catch (_) {}
    if (mounted) {
      setState(() => _loading = false);
    }
  }

  Future<void> _quickSaveWholesaler() async {
    final phone = WhatsAppShareService.normalizePhone10(
      widget.phoneController.text,
    );
    if (phone.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Enter a valid 10-digit wholesaler WhatsApp number first.'),
          backgroundColor: AppColors.warning,
        ),
      );
      return;
    }

    final nameCtrl = TextEditingController(
      text: widget.nameController.text.trim(),
    );
    final savedName = await showDialog<String>(
      context: context,
      builder: (dCtx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: const Text(
          'Save Wholesaler Number',
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'WhatsApp: +91 $phone',
              style: const TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w700,
                color: AppColors.primary,
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: nameCtrl,
              autofocus: true,
              decoration: const InputDecoration(
                labelText: 'Wholesaler / Agency Name *',
                hintText: 'e.g. Shree Ganesh Distributors',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dCtx),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () {
              final val = nameCtrl.text.trim();
              if (val.isNotEmpty) Navigator.pop(dCtx, val);
            },
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.primary,
              foregroundColor: Colors.white,
            ),
            child: const Text('Save'),
          ),
        ],
      ),
    );

    if (savedName == null || !mounted) return;
    setState(() => _savingSupplier = true);
    final res = await ApiService.post(ApiEndpoints.suppliers, {
      'supplier_name': savedName,
      'mobile': phone,
    });
    if (!mounted) return;
    setState(() => _savingSupplier = false);

    if (res.success) {
      widget.nameController.text = savedName;
      await _loadSuppliers();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Wholesaler "$savedName" saved for 1-tap orders!'),
            backgroundColor: const Color(0xFF059669),
          ),
        );
      }
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(res.message ?? 'Could not save wholesaler'),
          backgroundColor: AppColors.error,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(
                Icons.local_shipping_outlined,
                size: 15,
                color: AppColors.primary,
              ),
              const SizedBox(width: 6),
              const Expanded(
                child: Text(
                  'Wholesaler WhatsApp Number',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: AppColors.textPrimary,
                  ),
                ),
              ),
              if (!_savingSupplier)
                InkWell(
                  onTap: _quickSaveWholesaler,
                  borderRadius: BorderRadius.circular(6),
                  child: const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    child: Text(
                      '+ Save Number',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: AppColors.primary,
                      ),
                    ),
                  ),
                ),
            ],
          ),
          if (!_loading && _suppliers.isNotEmpty) ...[
            const SizedBox(height: 8),
            SizedBox(
              height: 30,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: _suppliers.length,
                separatorBuilder: (_, _) => const SizedBox(width: 6),
                itemBuilder: (_, idx) {
                  final s = _suppliers[idx];
                  final isSelected = _selectedSupplierId == s.id;
                  final phoneStr = WhatsAppShareService.normalizePhone10(s.mobile);
                  return ChoiceChip(
                    selected: isSelected,
                    visualDensity: VisualDensity.compact,
                    materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    labelPadding: const EdgeInsets.symmetric(horizontal: 4),
                    selectedColor: const Color(0xFFCCFBF1),
                    label: Text(
                      phoneStr.isNotEmpty
                          ? '${s.supplierName} ($phoneStr)'
                          : s.supplierName,
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
                        color: isSelected
                            ? const Color(0xFF0F766E)
                            : AppColors.textSecondary,
                      ),
                    ),
                    onSelected: (_) {
                      setState(() {
                        _selectedSupplierId = s.id;
                        widget.nameController.text = s.supplierName;
                        if (phoneStr.isNotEmpty) {
                          widget.phoneController.text = phoneStr;
                        }
                      });
                    },
                  );
                },
              ),
            ),
          ],
          const SizedBox(height: 8),
          TextField(
            controller: widget.phoneController,
            keyboardType: TextInputType.phone,
            maxLength: 13,
            style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600),
            decoration: InputDecoration(
              counterText: '',
              isDense: true,
              hintText: '10-digit WhatsApp no. (or leave blank to pick in WA)',
              hintStyle: const TextStyle(fontSize: 12),
              prefixText: '+91 ',
              filled: true,
              fillColor: Colors.white,
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 10,
                vertical: 9,
              ),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(8),
                borderSide: const BorderSide(color: Color(0xFFCBD5E1)),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

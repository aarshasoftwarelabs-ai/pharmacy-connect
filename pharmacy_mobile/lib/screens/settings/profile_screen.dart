import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import '../../core/api/api_endpoints.dart';
import '../../core/api/api_service.dart';
import '../../core/constants/app_colors.dart';
import '../../core/services/storage_service.dart';
import '../../providers/auth_provider.dart';
import '../../providers/billing_provider.dart';
import '../../providers/inventory_provider.dart';
import '../../providers/subscription_provider.dart';
import '../../widgets/subscription_renewal_modal.dart';
import '../../widgets/bluetooth_printer_modal.dart';
import '../../widgets/messaging_gateway_modal.dart';
import '../../core/services/thermal_printer_service.dart';
import '../auth/login_screen.dart';
import 'privacy_policy_screen.dart';

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final auth = context.read<AuthProvider>();
      final subProvider = context.read<SubscriptionProvider>();
      subProvider.fetchSubscription(auth.pharmacyId);
      if (auth.pharmacyId > 0) {
        final res = await ApiService.get(ApiEndpoints.pharmacyDetails(auth.pharmacyId));
        if (res.success && res.data is Map) {
          await StorageService.setPharmacy(Map<String, dynamic>.from(res.data as Map));
          if (mounted) setState(() {});
        }
      }
    });
  }

  void _copyToClipboard(String text, String label) {
    Clipboard.setData(ClipboardData(text: text));
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        content: Text('$label copied to clipboard!'),
        duration: const Duration(seconds: 1),
      ),
    );
  }

  String _nonEmptyOr(dynamic primary, [String? secondary, String fallback = 'Not provided']) {
    final p = primary?.toString().trim() ?? '';
    if (p.isNotEmpty) return p;
    final s = secondary?.trim() ?? '';
    if (s.isNotEmpty) return s;
    return fallback;
  }

  Future<void> _showEditStoreDetailsSheet(BuildContext context) async {
    final auth = context.read<AuthProvider>();
    final pharmacy = Map<String, dynamic>.from(StorageService.getPharmacy() ?? <String, dynamic>{});

    final nameCtrl = TextEditingController(
      text: _nonEmptyOr(pharmacy['name'], auth.pharmacyName, ''),
    );
    final dlCtrl = TextEditingController(
      text: _nonEmptyOr(
        pharmacy['regNo'] ?? pharmacy['reg_no'] ?? pharmacy['drug_license_number'],
        null,
        '',
      ),
    );
    final gstCtrl = TextEditingController(
      text: _nonEmptyOr(pharmacy['gstin'], null, ''),
    );
    final phoneCtrl = TextEditingController(
      text: _nonEmptyOr(pharmacy['phone'], auth.user?.phone, ''),
    );
    final emailCtrl = TextEditingController(
      text: _nonEmptyOr(pharmacy['email'], auth.user?.email, ''),
    );
    final addressCtrl = TextEditingController(
      text: _nonEmptyOr(pharmacy['address'], null, ''),
    );

    final formKey = GlobalKey<FormState>();
    bool isSaving = false;

    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (sheetCtx) {
        return StatefulBuilder(
          builder: (modalCtx, setModalState) {
            return Padding(
              padding: EdgeInsets.only(bottom: MediaQuery.of(modalCtx).viewInsets.bottom),
              child: SafeArea(
                top: true,
                bottom: false,
                child: Container(
                  decoration: const BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
                  ),
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
                  child: SingleChildScrollView(
                    child: Form(
                      key: formKey,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Center(
                            child: Container(
                              width: 36,
                              height: 4,
                              decoration: BoxDecoration(
                                color: const Color(0xFFCBD5E1),
                                borderRadius: BorderRadius.circular(2),
                              ),
                            ),
                          ),
                          const SizedBox(height: 14),
                          Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(8),
                                decoration: BoxDecoration(
                                  color: AppColors.primarySubtle,
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: const Icon(Icons.edit_note_rounded, color: AppColors.primary, size: 22),
                              ),
                              const SizedBox(width: 10),
                              const Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Edit Store & Licenses',
                                      style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: AppColors.textPrimary),
                                    ),
                                    Text(
                                      'Changes sync directly to cloud & invoices',
                                      style: TextStyle(fontSize: 11.5, color: AppColors.textSecondary),
                                    ),
                                  ],
                                ),
                              ),
                              IconButton(
                                onPressed: isSaving ? null : () => Navigator.pop(sheetCtx),
                                icon: const Icon(Icons.close_rounded, color: AppColors.textMuted),
                              ),
                            ],
                          ),
                          const SizedBox(height: 16),
                          _buildEditField(
                            controller: nameCtrl,
                            label: 'Pharmacy Name *',
                            hint: 'e.g. DavaSetu Pharmacy',
                            icon: Icons.storefront_rounded,
                            validator: (v) => (v == null || v.trim().isEmpty) ? 'Pharmacy name is required' : null,
                          ),
                          const SizedBox(height: 12),
                          _buildEditField(
                            controller: dlCtrl,
                            label: 'Drug License No. (Form 20/21)',
                            hint: 'e.g. GJ-AMD-123456',
                            icon: Icons.badge_outlined,
                            textCapitalization: TextCapitalization.characters,
                          ),
                          const SizedBox(height: 12),
                          _buildEditField(
                            controller: gstCtrl,
                            label: 'GSTIN Number',
                            hint: 'e.g. 24AAAAA0000A1Z5',
                            icon: Icons.receipt_long_outlined,
                            textCapitalization: TextCapitalization.characters,
                            validator: (v) {
                              final g = v?.trim() ?? '';
                              if (g.isNotEmpty && g.length != 15) {
                                return 'GSTIN must be 15 characters (or leave blank)';
                              }
                              return null;
                            },
                          ),
                          const SizedBox(height: 12),
                          _buildEditField(
                            controller: phoneCtrl,
                            label: 'Pharmacy Helpline',
                            hint: '10-digit phone number',
                            icon: Icons.phone_android_rounded,
                            keyboardType: TextInputType.phone,
                          ),
                          const SizedBox(height: 12),
                          _buildEditField(
                            controller: emailCtrl,
                            label: 'Official Email',
                            hint: 'store@example.com',
                            icon: Icons.mail_outline_rounded,
                            keyboardType: TextInputType.emailAddress,
                          ),
                          const SizedBox(height: 12),
                          _buildEditField(
                            controller: addressCtrl,
                            label: 'Store Address',
                            hint: 'Shop no, street, city',
                            icon: Icons.location_on_outlined,
                            maxLines: 2,
                          ),
                          const SizedBox(height: 18),
                          SizedBox(
                            height: 48,
                            child: ElevatedButton.icon(
                              onPressed: isSaving
                                  ? null
                                  : () async {
                                      if (!(formKey.currentState?.validate() ?? false)) return;
                                      final messenger = ScaffoldMessenger.of(context);
                                      setModalState(() => isSaving = true);

                                      final cleanGstin = gstCtrl.text.trim().toUpperCase();
                                      final cleanDl = dlCtrl.text.trim().toUpperCase();
                                      final payload = <String, dynamic>{
                                        'name': nameCtrl.text.trim(),
                                        'address': addressCtrl.text.trim().isEmpty
                                            ? (pharmacy['address']?.toString() ?? 'India')
                                            : addressCtrl.text.trim(),
                                        'phone': phoneCtrl.text.trim(),
                                        'email': emailCtrl.text.trim(),
                                        'regNo': cleanDl,
                                        'gstin': cleanGstin,
                                        'gstRegistered': cleanGstin.isNotEmpty,
                                      };

                                      final res = await ApiService.put(
                                        ApiEndpoints.pharmacyDetails(auth.pharmacyId),
                                        payload,
                                      );

                                      if (!mounted) return;
                                      if (res.success) {
                                        final updatedMap = res.data is Map
                                            ? Map<String, dynamic>.from(res.data as Map)
                                            : <String, dynamic>{...pharmacy, ...payload};
                                        await auth.updatePharmacySnapshot(updatedMap);
                                        if (sheetCtx.mounted) Navigator.pop(sheetCtx);
                                        if (mounted) {
                                          setState(() {});
                                          messenger.showSnackBar(
                                            const SnackBar(
                                              behavior: SnackBarBehavior.floating,
                                              backgroundColor: Color(0xFF059669),
                                              content: Text('Store identification & licenses updated!'),
                                            ),
                                          );
                                        }
                                      } else {
                                        if (sheetCtx.mounted) setModalState(() => isSaving = false);
                                        messenger.showSnackBar(
                                          SnackBar(
                                            behavior: SnackBarBehavior.floating,
                                            backgroundColor: AppColors.error,
                                            content: Text(res.message ?? 'Could not update store profile'),
                                          ),
                                        );
                                      }
                                    },
                              style: ElevatedButton.styleFrom(
                                backgroundColor: AppColors.primary,
                                foregroundColor: Colors.white,
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                                elevation: 0,
                              ),
                              icon: isSaving
                                  ? const SizedBox(
                                      width: 16,
                                      height: 16,
                                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                                    )
                                  : const Icon(Icons.save_rounded, size: 18),
                              label: Text(
                                isSaving ? 'Saving...' : 'Save Changes',
                                style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            );
          },
        );
      },
    );

    nameCtrl.dispose();
    dlCtrl.dispose();
    gstCtrl.dispose();
    phoneCtrl.dispose();
    emailCtrl.dispose();
    addressCtrl.dispose();
  }

  Widget _buildEditField({
    required TextEditingController controller,
    required String label,
    required String hint,
    required IconData icon,
    TextInputType keyboardType = TextInputType.text,
    TextCapitalization textCapitalization = TextCapitalization.none,
    int maxLines = 1,
    String? Function(String?)? validator,
  }) {
    return TextFormField(
      controller: controller,
      keyboardType: keyboardType,
      textCapitalization: textCapitalization,
      maxLines: maxLines,
      validator: validator,
      style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: AppColors.textPrimary),
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        prefixIcon: Icon(icon, size: 18, color: AppColors.primary),
        filled: true,
        fillColor: const Color(0xFFF8FAFC),
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final subProvider = context.watch<SubscriptionProvider>();
    final sub = subProvider.subscription;
    final pharmacy = StorageService.getPharmacy();
    final phoneStr = _nonEmptyOr(pharmacy?['phone'], auth.user?.phone, 'Not provided');
    final emailStr = _nonEmptyOr(pharmacy?['email'], auth.user?.email, 'Not provided');
    final gstStr = _nonEmptyOr(pharmacy?['gstin'], null, 'Not registered');
    final dlStr = _nonEmptyOr(
      pharmacy?['regNo'] ?? pharmacy?['reg_no'] ?? pharmacy?['drug_license_number'],
      null,
      'Not provided',
    );

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Store Profile & Settings'),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // 1. Futuristic Glassmorphic Pharmacy Profile Hero
            Container(
              decoration: BoxDecoration(
                gradient: AppColors.heroGradient,
                borderRadius: BorderRadius.circular(24),
                boxShadow: AppColors.glowShadow,
              ),
              child: Stack(
                children: [
                  // Decorative background shapes
                  Positioned(
                    right: -20,
                    top: -20,
                    child: Container(
                      width: 140,
                      height: 140,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: Colors.white.withValues(alpha: 0.08),
                      ),
                    ),
                  ),
                  Positioned(
                    left: -30,
                    bottom: -30,
                    child: Container(
                      width: 120,
                      height: 120,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: Colors.white.withValues(alpha: 0.05),
                      ),
                    ),
                  ),

                  Padding(
                    padding: const EdgeInsets.all(22),
                    child: Column(
                      children: [
                        // Store Avatar & Verified Badge
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Container(
                              padding: const EdgeInsets.all(3),
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                border: Border.all(color: Colors.white, width: 2),
                                boxShadow: [
                                  BoxShadow(
                                    color: Colors.black.withValues(alpha: 0.15),
                                    blurRadius: 10,
                                  ),
                                ],
                              ),
                              child: CircleAvatar(
                                radius: 34,
                                backgroundColor: Colors.white,
                                child: Container(
                                  padding: const EdgeInsets.all(10),
                                  decoration: BoxDecoration(
                                    gradient: AppColors.emeraldGradient,
                                    shape: BoxShape.circle,
                                  ),
                                  child: const Icon(Icons.local_pharmacy_rounded, size: 28, color: Colors.white),
                                ),
                              ),
                            ),
                            const SizedBox(width: 16),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                    decoration: BoxDecoration(
                                      color: Colors.white.withValues(alpha: 0.2),
                                      borderRadius: BorderRadius.circular(20),
                                      border: Border.all(color: Colors.white.withValues(alpha: 0.3)),
                                    ),
                                    child: const Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Icon(Icons.verified_rounded, color: Color(0xFF6EE7B7), size: 13),
                                        SizedBox(width: 4),
                                        Text(
                                          'VERIFIED PHARMACY',
                                          style: TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w800, letterSpacing: 0.6),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(height: 6),
                                  Text(
                                    auth.pharmacyName,
                                    style: const TextStyle(
                                      fontSize: 20,
                                      fontWeight: FontWeight.w900,
                                      color: Colors.white,
                                      letterSpacing: -0.2,
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    'Logged in as ${auth.userName} • ${auth.role.toUpperCase()}',
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: Colors.white.withValues(alpha: 0.85),
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),

                        const SizedBox(height: 18),
                        Divider(color: Colors.white.withValues(alpha: 0.2), height: 1),
                        const SizedBox(height: 14),

                        // Store Quick Actions Row
                        Row(
                          children: [
                            _buildHeroAction(
                              icon: Icons.phone_in_talk_rounded,
                              label: 'Call Store',
                              onTap: () => _copyToClipboard(phoneStr, 'Phone number'),
                            ),
                            const SizedBox(width: 8),
                            _buildHeroAction(
                              icon: Icons.alternate_email_rounded,
                              label: 'Email',
                              onTap: () => _copyToClipboard(emailStr, 'Email address'),
                            ),
                            const SizedBox(width: 8),
                            _buildHeroAction(
                              icon: Icons.badge_outlined,
                              label: 'Copy GST',
                              onTap: () => _copyToClipboard(gstStr, 'GSTIN'),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 16),

            // 1.5 Mobile Pro Subscription & License Card
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [Color(0xFFF8FAFC), Colors.white],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(20),
                border: Border.all(
                  color: (sub?.isExpired ?? false)
                      ? const Color(0xFFFCA5A5)
                      : (sub?.isExpiringSoon ?? false)
                          ? const Color(0xFFFDE68A)
                          : const Color(0xFFA7F3D0),
                  width: 1.5,
                ),
                boxShadow: AppColors.softShadow,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          gradient: const LinearGradient(
                            colors: [Color(0xFF0F766E), Color(0xFF059669)],
                          ),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: const Icon(Icons.workspace_premium_rounded, color: Colors.white, size: 24),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    sub?.planName ?? 'Mobile-Only Pro (1-Year Pass)',
                                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13.5, color: AppColors.textPrimary),
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                  decoration: BoxDecoration(
                                    color: (sub?.isExpired ?? false)
                                        ? const Color(0xFFFEE2E2)
                                        : (sub?.isExpiringSoon ?? false)
                                            ? const Color(0xFFFEF3C7)
                                            : const Color(0xFFDCFCE7),
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: Text(
                                    (sub?.isExpired ?? false)
                                        ? 'EXPIRED'
                                        : (sub?.isExpiringSoon ?? false)
                                            ? 'EXPIRING SOON'
                                            : (sub?.isLifetime ?? false)
                                                ? 'LIFETIME'
                                                : '${sub?.daysRemaining ?? 365}d LEFT',
                                    style: TextStyle(
                                      fontSize: 10,
                                      fontWeight: FontWeight.w800,
                                      color: (sub?.isExpired ?? false)
                                          ? const Color(0xFFDC2626)
                                          : (sub?.isExpiringSoon ?? false)
                                              ? const Color(0xFFD97706)
                                              : const Color(0xFF16A34A),
                                      letterSpacing: 0.5,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text(
                              sub?.subscriptionEndDate != null
                                  ? 'Valid till: ${sub!.subscriptionEndDate!.split('T')[0]} • Managed via DavaSetu PC / Admin'
                                  : 'Managed by Pharmacy Administrator',
                              style: const TextStyle(fontSize: 11, color: AppColors.textSecondary),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      Expanded(
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          decoration: BoxDecoration(
                            color: const Color(0xFFF1F5F9),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Row(
                            children: [
                              const Icon(Icons.verified_user_rounded, size: 14, color: Color(0xFF059669)),
                              const SizedBox(width: 6),
                              Flexible(
                                child: Text(
                                  'Store ID #${auth.pharmacyId}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      ElevatedButton.icon(
                        onPressed: () {
                          SubscriptionRenewalModal.show(
                            context,
                            pharmacyId: auth.pharmacyId,
                            pharmacyName: auth.pharmacyName,
                          );
                        },
                        icon: const Icon(Icons.info_outline_rounded, size: 14),
                        label: const Text(
                          'License Details',
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF059669),
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          elevation: 1,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),

            const SizedBox(height: 16),

            // 2. Cloud Database Connection Status (Clean, Non-Technical)
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.cardBorder),
                boxShadow: AppColors.softShadow,
              ),
              child: Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFECFDF5),
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: const Color(0xFFA7F3D0)),
                    ),
                    child: const Icon(Icons.cloud_done_rounded, color: Color(0xFF059669), size: 26),
                  ),
                  const SizedBox(width: 14),
                  const Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Flexible(
                              child: Text(
                                'Cloud Database Synced',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: AppColors.textPrimary),
                              ),
                            ),
                            SizedBox(width: 6),
                            Icon(Icons.check_circle_rounded, color: Color(0xFF10B981), size: 16),
                          ],
                        ),
                        SizedBox(height: 4),
                        Text(
                          'All medicines, POS bills & customers are securely backed up in realtime.',
                          style: TextStyle(fontSize: 11, color: AppColors.textSecondary, height: 1.3),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 16),

            // 3. Store Credentials & Compliance Cards
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.cardBorder),
                boxShadow: AppColors.softShadow,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Expanded(
                        child: Text(
                          'Store Identification & Licenses',
                          style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
                        ),
                      ),
                      if (!auth.isStaff && auth.pharmacyId > 0)
                        TextButton.icon(
                          onPressed: () => _showEditStoreDetailsSheet(context),
                          icon: const Icon(Icons.edit_rounded, size: 15, color: AppColors.primary),
                          label: const Text(
                            'Edit',
                            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.bold, color: AppColors.primary),
                          ),
                          style: TextButton.styleFrom(
                            backgroundColor: AppColors.primarySubtle,
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  _buildSmartRow(
                    icon: Icons.badge_outlined,
                    label: 'Drug License',
                    value: dlStr,
                    badge: dlStr != 'Not provided' ? 'ACTIVE' : 'NOT SET',
                    badgeColor: dlStr != 'Not provided' ? AppColors.success : AppColors.textMuted,
                    badgeBg: dlStr != 'Not provided' ? AppColors.successBg : const Color(0xFFF1F5F9),
                    onCopy: () => _copyToClipboard(dlStr, 'Drug License'),
                  ),
                  const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Divider(height: 1)),
                  _buildSmartRow(
                    icon: Icons.receipt_long_outlined,
                    label: 'GSTIN Registration',
                    value: gstStr,
                    badge: gstStr != 'Not registered' ? 'VERIFIED' : 'UNREGISTERED',
                    badgeColor: gstStr != 'Not registered' ? AppColors.primary : AppColors.textMuted,
                    badgeBg: gstStr != 'Not registered' ? AppColors.primarySubtle : const Color(0xFFF1F5F9),
                    onCopy: () => _copyToClipboard(gstStr, 'GSTIN'),
                  ),
                  const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Divider(height: 1)),
                  _buildSmartRow(
                    icon: Icons.phone_android_rounded,
                    label: 'Pharmacy Helpline',
                    value: phoneStr,
                    badge: 'CALL',
                    badgeColor: Colors.blue,
                    badgeBg: AppColors.infoBg,
                    onCopy: () => _copyToClipboard(phoneStr, 'Phone'),
                  ),
                  const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Divider(height: 1)),
                  _buildSmartRow(
                    icon: Icons.mail_outline_rounded,
                    label: 'Official Email',
                    value: emailStr,
                    badge: 'OFFICIAL',
                    badgeColor: Colors.indigo,
                    badgeBg: Colors.indigo.shade50,
                    onCopy: () => _copyToClipboard(emailStr, 'Email'),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 16),

            // 4. System Diagnostics & App Info
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: AppColors.cardBorder),
              ),
              child: Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.primarySubtle,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: const Icon(Icons.shield_outlined, color: AppColors.primary, size: 22),
                  ),
                  const SizedBox(width: 12),
                  const Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('DavaSetu Mobile POS Engine', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                        SizedBox(height: 2),
                        Text('v1.0.0 • Enterprise Edition • Local & Cloud Sync', style: TextStyle(fontSize: 11, color: AppColors.textSecondary)),
                      ],
                    ),
                  ),
                  const Icon(Icons.check_circle_rounded, color: AppColors.success, size: 20),
                ],
              ),
            ),

            const SizedBox(height: 16),

            // 4.5 Bluetooth Thermal Hardware Printer
            FutureBuilder<String?>(
              future: ThermalPrinterService.instance.getSavedPrinterName(),
              builder: (ctx, snapshot) {
                final printerName = snapshot.data;
                return Container(
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: AppColors.cardBorder),
                    boxShadow: AppColors.softShadow,
                  ),
                  child: Material(
                    color: Colors.transparent,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(20),
                      onTap: () async {
                        await BluetoothPrinterModal.show(context, storeName: auth.pharmacyName);
                        setState(() {});
                      },
                      child: Padding(
                        padding: const EdgeInsets.all(18),
                        child: Row(
                          children: [
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: const Color(0xFFEFF6FF),
                                borderRadius: BorderRadius.circular(16),
                                border: Border.all(color: const Color(0xFFDBEAFE)),
                              ),
                              child: const Icon(Icons.print_rounded, color: Color(0xFF2563EB), size: 24),
                            ),
                            const SizedBox(width: 14),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      const Flexible(
                                        child: Text(
                                          'Thermal Receipt Printer',
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: AppColors.textPrimary),
                                        ),
                                      ),
                                      const SizedBox(width: 6),
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                                        decoration: BoxDecoration(
                                          color: printerName != null ? const Color(0xFFDCFCE7) : const Color(0xFFF1F5F9),
                                          borderRadius: BorderRadius.circular(6),
                                        ),
                                        child: Text(
                                          printerName != null ? 'CONNECTED' : 'NOT SET',
                                          style: TextStyle(
                                            fontSize: 9.5,
                                            fontWeight: FontWeight.w800,
                                            color: printerName != null ? const Color(0xFF15803D) : AppColors.textMuted,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 3),
                                  Text(
                                    printerName != null
                                        ? '$printerName (58mm/80mm Ready)'
                                        : 'Connect ₹1,500 - ₹2,000 Bluetooth POS printer',
                                    style: const TextStyle(fontSize: 11.5, color: AppColors.textSecondary),
                                  ),
                                ],
                              ),
                            ),
                            const Icon(Icons.chevron_right_rounded, color: AppColors.textMuted, size: 22),
                          ],
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),

            const SizedBox(height: 16),

            // 4.6 Automated WhatsApp & SMS Gateway Card
            Container(
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.cardBorder),
                boxShadow: AppColors.softShadow,
              ),
              child: Material(
                color: Colors.transparent,
                child: InkWell(
                  borderRadius: BorderRadius.circular(20),
                  onTap: () async {
                    await MessagingGatewayModal.show(context, pharmacyName: auth.pharmacyName);
                    setState(() {});
                  },
                  child: Padding(
                    padding: const EdgeInsets.all(18),
                    child: Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: const Color(0xFFECFDF5),
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: const Color(0xFFA7F3D0)),
                          ),
                          child: const Icon(Icons.mark_chat_unread_rounded, color: Color(0xFF059669), size: 24),
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  const Flexible(
                                    child: Text(
                                      'Auto WhatsApp Invoicing',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: AppColors.textPrimary),
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                                    decoration: BoxDecoration(
                                      color: const Color(0xFFDCFCE7),
                                      borderRadius: BorderRadius.circular(6),
                                    ),
                                    child: const Text(
                                      'ACTIVE',
                                      style: TextStyle(
                                        fontSize: 9.5,
                                        fontWeight: FontWeight.w800,
                                        color: Color(0xFF15803D),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 3),
                              const Text(
                                'Auto-sends digital receipts to customer WhatsApp',
                                style: TextStyle(fontSize: 11.5, color: AppColors.textSecondary),
                              ),
                            ],
                          ),
                        ),
                        const Icon(Icons.chevron_right_rounded, color: AppColors.textMuted, size: 22),
                      ],
                    ),
                  ),
                ),
              ),
            ),

            const SizedBox(height: 16),

            // 4.7 Privacy Policy & Compliance
            Container(
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.cardBorder),
                boxShadow: AppColors.softShadow,
              ),
              child: Material(
                color: Colors.transparent,
                child: InkWell(
                  borderRadius: BorderRadius.circular(20),
                  onTap: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(builder: (_) => const PrivacyPolicyScreen()),
                    );
                  },
                  child: Padding(
                    padding: const EdgeInsets.all(18),
                    child: Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: const Color(0xFFF0FDFA),
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: const Color(0xFF99F6E4)),
                          ),
                          child: const Icon(Icons.privacy_tip_outlined, color: AppColors.primary, size: 24),
                        ),
                        const SizedBox(width: 14),
                        const Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Privacy Policy & App Rules',
                                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: AppColors.textPrimary),
                              ),
                              SizedBox(height: 3),
                              Text(
                                'Permissions, data safety & pharmacy compliance',
                                style: TextStyle(fontSize: 11.5, color: AppColors.textSecondary),
                              ),
                            ],
                          ),
                        ),
                        const Icon(Icons.chevron_right_rounded, color: AppColors.textMuted, size: 22),
                      ],
                    ),
                  ),
                ),
              ),
            ),

            const SizedBox(height: 24),

            // 5. Logout Button
            OutlinedButton.icon(
              onPressed: () {
                showDialog(
                  context: context,
                  builder: (ctx) => AlertDialog(
                    title: const Text('Logout Session'),
                    content: const Text('Are you sure you want to log out of DavaSetu Pharmacy Mobile?'),
                    actions: [
                      TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
                      ElevatedButton(
                        style: ElevatedButton.styleFrom(backgroundColor: AppColors.error),
                        onPressed: () async {
                          Navigator.pop(ctx);
                          final billing = context.read<BillingProvider>();
                          final inventory = context.read<InventoryProvider>();
                          final subscription = context.read<SubscriptionProvider>();
                          billing.clearSessionData();
                          inventory.clearSessionData();
                          subscription.clearSessionData();
                          await auth.logout();
                          if (context.mounted) {
                            Navigator.pushAndRemoveUntil(
                              context,
                              MaterialPageRoute(builder: (_) => const LoginScreen()),
                              (route) => false,
                            );
                          }
                        },
                        child: const Text('Log Out', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                      ),
                    ],
                  ),
                );
              },
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.error,
                side: const BorderSide(color: Color(0xFFFCA5A5)),
                backgroundColor: const Color(0xFFFEF2F2),
                padding: const EdgeInsets.symmetric(vertical: 14),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              ),
              icon: const Icon(Icons.logout_rounded),
              label: const Text('Sign Out of Terminal', style: TextStyle(fontWeight: FontWeight.bold)),
            ),

            const SizedBox(height: 20),

            // 6. Delete Account (Play Store Compliance)
            if (!auth.isStaff)
              OutlinedButton.icon(
                onPressed: () {
                  showDialog(
                    context: context,
                    builder: (ctx) => AlertDialog(
                      title: const Text('Delete Account'),
                      content: const Text(
                        'This will permanently delete your pharmacy account, all bills, inventory, and customer data. This action cannot be undone.',
                      ),
                      actions: [
                        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
                        ElevatedButton(
                          style: ElevatedButton.styleFrom(backgroundColor: AppColors.error),
                          onPressed: () async {
                            Navigator.pop(ctx);
                            final ok = await auth.deleteAccount();
                            if (context.mounted) {
                              if (ok) {
                                Navigator.pushAndRemoveUntil(
                                  context,
                                  MaterialPageRoute(builder: (_) => const LoginScreen()),
                                  (route) => false,
                                );
                              } else {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(
                                    content: Text(auth.errorMessage ?? 'Account deletion failed'),
                                    backgroundColor: AppColors.error,
                                  ),
                                );
                              }
                            }
                          },
                          child: const Text('Delete Permanently', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                        ),
                      ],
                    ),
                  );
                },
                style: OutlinedButton.styleFrom(
                  foregroundColor: AppColors.error,
                  side: const BorderSide(color: Color(0xFFFCA5A5)),
                  backgroundColor: const Color(0xFFFEF2F2),
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
                icon: const Icon(Icons.delete_forever_rounded),
                label: const Text('Delete My Account', style: TextStyle(fontWeight: FontWeight.bold)),
              ),

            const SizedBox(height: 20),
          ],
        ),
      ),
    );
  }

  Widget _buildHeroAction({required IconData icon, required String label, required VoidCallback onTap}) {
    return Expanded(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8),
          decoration: BoxDecoration(
            color: Colors.white.withValues(alpha: 0.15),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: Colors.white.withValues(alpha: 0.2)),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 14, color: Colors.white),
              const SizedBox(width: 6),
              Text(label, style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold)),
            ],
          ),
        ),
      ),
    );
  }


  Widget _buildSmartRow({
    required IconData icon,
    required String label,
    required String value,
    required String badge,
    required Color badgeColor,
    required Color badgeBg,
    required VoidCallback onCopy,
  }) {
    return Row(
      children: [
        Container(
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: AppColors.background,
            borderRadius: BorderRadius.circular(10),
          ),
          child: Icon(icon, size: 18, color: AppColors.primary),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: const TextStyle(fontSize: 11, color: AppColors.textMuted, fontWeight: FontWeight.w500)),
              const SizedBox(height: 2),
              Text(
                value,
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
              ),
            ],
          ),
        ),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
          decoration: BoxDecoration(color: badgeBg, borderRadius: BorderRadius.circular(6)),
          child: Text(
            badge,
            style: TextStyle(fontSize: 9, fontWeight: FontWeight.w800, color: badgeColor, letterSpacing: 0.5),
          ),
        ),
        IconButton(
          icon: const Icon(Icons.copy_rounded, size: 16, color: AppColors.textMuted),
          tooltip: 'Copy',
          onPressed: onCopy,
        ),
      ],
    );
  }
}

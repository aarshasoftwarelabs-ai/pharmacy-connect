import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../../core/constants/app_colors.dart';
import '../../models/medicine_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/billing_provider.dart';
import '../../providers/inventory_provider.dart';
import '../auth/login_screen.dart';
import '../billing/camera_barcode_scanner_screen.dart';
import '../customers/customers_screen.dart';
import '../reports/reports_screen.dart';
import '../settings/profile_screen.dart';
import '../staff/staff_scanner_screen.dart';
import '../suppliers/suppliers_screen.dart';
import '../../providers/subscription_provider.dart';
import '../../widgets/subscription_renewal_modal.dart';

class DashboardScreen extends StatefulWidget {
  final Function(int)? onNavigateTab;

  const DashboardScreen({super.key, this.onNavigateTab});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> with SingleTickerProviderStateMixin {
  final _currency = NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 0);
  late final AnimationController _pulseController;

  @override
  void initState() {
    super.initState();
    _pulseController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1500),
    )..repeat(reverse: true);

    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<InventoryProvider>().fetchMedicines();
      final auth = context.read<AuthProvider>();
      context.read<BillingProvider>().fetchBills(auth.pharmacyId);
      context.read<SubscriptionProvider>().fetchSubscription(auth.pharmacyId);
    });
  }

  @override
  void dispose() {
    _pulseController.dispose();
    super.dispose();
  }

  String _getGreeting() {
    final hour = DateTime.now().hour;
    if (hour < 12) return 'Good Morning ☀️';
    if (hour < 17) return 'Good Afternoon 🌤️';
    return 'Good Evening 🌙';
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final inventory = context.watch<InventoryProvider>();
    final billing = context.watch<BillingProvider>();
    final subProvider = context.watch<SubscriptionProvider>();
    final sub = subProvider.subscription;

    final lowStockList = inventory.lowStockMedicines;
    final totalInventoryCount = inventory.allMedicines.length;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        leading: Padding(
          padding: const EdgeInsets.only(left: 14.0),
          child: Center(
            child: Container(
              padding: const EdgeInsets.all(7),
              decoration: BoxDecoration(
                color: AppColors.primarySubtle,
                shape: BoxShape.circle,
                border: Border.all(color: AppColors.primary.withValues(alpha: 0.2)),
              ),
              child: const Icon(Icons.local_pharmacy_rounded, color: AppColors.primary, size: 20),
            ),
          ),
        ),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              _getGreeting(),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 11, color: AppColors.textSecondary, fontWeight: FontWeight.w600),
            ),
            Text(
              auth.pharmacyName,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: AppColors.textPrimary),
            ),
          ],
        ),
        actions: [
          // Live POS Status Pill
          Container(
            margin: const EdgeInsets.symmetric(vertical: 14),
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
            decoration: BoxDecoration(
              color: const Color(0xFFDCFCE7),
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFF86EFAC)),
            ),
            child: const Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.circle, size: 7, color: Color(0xFF16A34A)),
                SizedBox(width: 4),
                Text(
                  'Live',
                  style: TextStyle(color: Color(0xFF15803D), fontSize: 10, fontWeight: FontWeight.w800),
                ),
              ],
            ),
          ),
          IconButton(
            padding: const EdgeInsets.all(6),
            constraints: const BoxConstraints(minWidth: 34, minHeight: 34),
            icon: const Icon(Icons.qr_code_scanner_rounded, color: AppColors.primary, size: 21),
            tooltip: 'Staff Barcode Scanner Mode (બારકોડ સ્કેનર)',
            onPressed: () async {
              final allowed = await SubscriptionRenewalModal.guardWriteAccess(
                context,
                featureName: 'Staff Barcode Scanner',
              );
              if (!allowed || !context.mounted) return;
              Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const StaffScannerScreen()),
              );
            },
          ),
          IconButton(
            padding: const EdgeInsets.all(6),
            constraints: const BoxConstraints(minWidth: 34, minHeight: 34),
            icon: const Icon(Icons.settings_outlined, color: AppColors.textPrimary, size: 21),
            tooltip: 'Store Settings & Profile',
            onPressed: () {
              Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const ProfileScreen()),
              );
            },
          ),
          IconButton(
            padding: const EdgeInsets.all(6),
            constraints: const BoxConstraints(minWidth: 34, minHeight: 34),
            icon: const Icon(Icons.logout_rounded, color: AppColors.error, size: 21),
            tooltip: 'Sign Out (લોગ આઉટ)',
            onPressed: () {
              showDialog(
                context: context,
                builder: (ctx) => AlertDialog(
                  title: const Text('Logout Session'),
                  content: const Text('Are you sure you want to log out of DavaSetu Mobile?'),
                  actions: [
                    TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
                    ElevatedButton(
                      style: ElevatedButton.styleFrom(backgroundColor: AppColors.error),
                      onPressed: () async {
                        Navigator.pop(ctx);
                        final billing = context.read<BillingProvider>();
                        final inventory = context.read<InventoryProvider>();
                        billing.clearSessionData();
                        inventory.clearSessionData();
                        await context.read<AuthProvider>().logout();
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
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          final auth = context.read<AuthProvider>();
          await Future.wait([
            inventory.fetchMedicines(),
            billing.fetchBills(auth.pharmacyId),
            subProvider.fetchSubscription(auth.pharmacyId),
          ]);
        },
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 90),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Subscription Expiring Soon / Expired Alert Banner
              if (sub != null && (sub.isExpiringSoon || sub.isExpired))
                Container(
                  margin: const EdgeInsets.only(bottom: 14),
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  decoration: BoxDecoration(
                    color: sub.isExpired ? const Color(0xFFFEF2F2) : const Color(0xFFFFFBEB),
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(
                      color: sub.isExpired ? const Color(0xFFFCA5A5) : const Color(0xFFFDE68A),
                      width: 1.5,
                    ),
                  ),
                  child: Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: sub.isExpired ? const Color(0xFFFEE2E2) : const Color(0xFFFEF3C7),
                          shape: BoxShape.circle,
                        ),
                        child: Icon(
                          sub.isExpired ? Icons.lock_clock_rounded : Icons.access_time_filled_rounded,
                          color: sub.isExpired ? const Color(0xFFDC2626) : const Color(0xFFD97706),
                          size: 20,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              sub.isExpired
                                  ? '⛔ Mobile License Expired'
                                  : '⚠️ License Expiring in ${sub.daysRemaining} Days',
                              style: TextStyle(
                                fontWeight: FontWeight.bold,
                                fontSize: 13,
                                color: sub.isExpired ? const Color(0xFF991B1B) : const Color(0xFF92400E),
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              sub.isExpired
                                  ? 'Your store license has expired. Contact your administrator to reactivate.'
                                  : 'Store license expires soon. Manage plan from DavaSetu PC Software or contact admin.',
                              style: TextStyle(
                                fontSize: 11,
                                color: sub.isExpired ? const Color(0xFFB91C1C) : const Color(0xFFB45309),
                              ),
                            ),
                          ],
                        ),
                      ),
                      ElevatedButton(
                        onPressed: () {
                          SubscriptionRenewalModal.show(
                            context,
                            pharmacyId: auth.pharmacyId,
                            pharmacyName: auth.pharmacyName,
                          );
                        },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: sub.isExpired ? const Color(0xFFDC2626) : const Color(0xFFD97706),
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                          elevation: 0,
                        ),
                        child: const Text('Status', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 11)),
                      ),
                    ],
                  ),
                ),

              // 1. Futuristic Hero Card: POS Quick Launch & Live Camera Scanner
              Container(
                padding: const EdgeInsets.all(22),
                decoration: BoxDecoration(
                  gradient: AppColors.heroGradient,
                  borderRadius: BorderRadius.circular(24),
                  boxShadow: AppColors.glowShadow,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                decoration: BoxDecoration(
                                  color: Colors.white.withValues(alpha: 0.2),
                                  borderRadius: BorderRadius.circular(20),
                                ),
                                child: const Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(Icons.bolt_rounded, size: 14, color: Colors.amberAccent),
                                    SizedBox(width: 4),
                                    Text(
                                      'INSTANT CHECKOUT',
                                      style: TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w900, letterSpacing: 0.5),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 8),
                              const Text(
                                'Counter POS Billing',
                                style: TextStyle(
                                  color: Colors.white,
                                  fontSize: 21,
                                  fontWeight: FontWeight.w900,
                                  letterSpacing: -0.3,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                'Scan medicine box barcode with camera or search to bill instantly.',
                                style: TextStyle(color: Colors.white.withValues(alpha: 0.85), fontSize: 12),
                              ),
                            ],
                          ),
                        ),
                        // Scanner Action Icon
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: Colors.white.withValues(alpha: 0.18),
                            borderRadius: BorderRadius.circular(18),
                            border: Border.all(color: Colors.white.withValues(alpha: 0.25)),
                          ),
                          child: const Icon(Icons.qr_code_scanner_rounded, size: 36, color: Colors.white),
                        ),
                      ],
                    ),

                    const SizedBox(height: 18),

                    // Quick Action Buttons
                    Row(
                      children: [
                        Expanded(
                          child: ElevatedButton.icon(
                            onPressed: () async {
                              final allowed = await SubscriptionRenewalModal.guardWriteAccess(
                                context,
                                featureName: 'Camera Barcode Scanner',
                              );
                              if (!allowed || !context.mounted) return;
                              CameraBarcodeScannerScreen.open(context);
                            },
                            style: ElevatedButton.styleFrom(
                              backgroundColor: Colors.white,
                              foregroundColor: AppColors.primaryDark,
                              elevation: 2,
                              padding: const EdgeInsets.symmetric(vertical: 12),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                            ),
                            icon: const Icon(Icons.camera_alt_rounded, size: 18, color: AppColors.primary),
                            label: const Text('Scan with Camera', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
                          ),
                        ),
                        const SizedBox(width: 10),
                        OutlinedButton.icon(
                          onPressed: () => widget.onNavigateTab?.call(1),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: Colors.white,
                            side: const BorderSide(color: Colors.white, width: 1.5),
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                          ),
                          icon: const Icon(Icons.shopping_bag_outlined, size: 18),
                          label: const Text('Open Cart', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                        ),
                      ],
                    ),
                  ],
                ),
              ),

              const SizedBox(height: 20),

              // 2. Smart Realtime KPI Metrics
              const Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Realtime Overview',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: AppColors.textPrimary),
                  ),
                  Text(
                    'Updated just now',
                    style: TextStyle(fontSize: 11, color: AppColors.textMuted, fontWeight: FontWeight.w500),
                  ),
                ],
              ),
              const SizedBox(height: 12),

              Row(
                children: [
                  Expanded(
                    child: Builder(
                      builder: (context) {
                        String salesTrend;
                        bool isPositiveTrend = true;
                        if (billing.todayBillsCount == 0 && billing.todaySales == 0) {
                          salesTrend = '0 bills recorded today';
                          isPositiveTrend = false;
                        } else if (billing.yesterdaySales > 0) {
                          final diff = billing.todaySales - billing.yesterdaySales;
                          final pct = ((diff / billing.yesterdaySales) * 100).abs().toStringAsFixed(1);
                          if (diff >= 0) {
                            salesTrend = '+$pct% vs yesterday';
                            isPositiveTrend = true;
                          } else {
                            salesTrend = '-$pct% vs yesterday';
                            isPositiveTrend = false;
                          }
                        } else {
                          salesTrend = '${billing.todayBillsCount} bill${billing.todayBillsCount == 1 ? '' : 's'} recorded today';
                          isPositiveTrend = true;
                        }

                        return _buildModernKpiCard(
                          title: 'Sales Today',
                          value: billing.isLoadingBills && billing.recentBills.isEmpty
                              ? '...'
                              : _currency.format(billing.todaySales),
                          trend: salesTrend,
                          isPositiveTrend: isPositiveTrend,
                          icon: Icons.currency_rupee_rounded,
                          color: AppColors.success,
                          bgColor: AppColors.successBg,
                          onTap: () => widget.onNavigateTab?.call(3),
                        );
                      },
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Builder(
                      builder: (context) {
                        final outOfStock = inventory.medicines.where((m) => m.stock <= 0).length;
                        final trendText = inventory.medicines.isEmpty
                            ? '0 medicines'
                            : (outOfStock > 0 ? '$outOfStock out of stock' : 'All stocked');
                        return _buildModernKpiCard(
                          title: 'Total Stock',
                          value: '$totalInventoryCount items',
                          trend: trendText,
                          isPositiveTrend: outOfStock == 0,
                          icon: Icons.medication_rounded,
                          color: AppColors.info,
                          bgColor: AppColors.infoBg,
                          onTap: () => widget.onNavigateTab?.call(2),
                        );
                      },
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),

              Row(
                children: [
                  Expanded(
                    child: _buildModernKpiCard(
                      title: 'Low Stock Alert',
                      value: '${inventory.lowStockCount} medicines',
                      trend: inventory.lowStockCount > 0 ? 'Needs restock' : 'All good',
                      isPositiveTrend: inventory.lowStockCount == 0,
                      icon: Icons.warning_amber_rounded,
                      color: AppColors.warning,
                      bgColor: AppColors.warningBg,
                      onTap: () => widget.onNavigateTab?.call(2),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: _buildModernKpiCard(
                      title: 'Current Cart',
                      value: '${billing.itemCount} items',
                      trend: billing.itemCount > 0 ? _currency.format(billing.grandTotal) : 'Empty',
                      isPositiveTrend: billing.itemCount > 0,
                      icon: Icons.shopping_cart_rounded,
                      color: AppColors.primary,
                      bgColor: AppColors.primarySubtle,
                      onTap: () => widget.onNavigateTab?.call(1),
                    ),
                  ),
                ],
              ),

              const SizedBox(height: 24),

              // 3. Quick Operations Hub
              const Text(
                'Pharmacy Services',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: AppColors.textPrimary),
              ),
              const SizedBox(height: 12),

              Column(
                children: [
                  Row(
                    children: [
                      _buildServicePill(
                        context,
                        title: 'Customers',
                        icon: Icons.people_alt_rounded,
                        color: Colors.blue,
                        onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const CustomersScreen())),
                      ),
                      const SizedBox(width: 10),
                      _buildServicePill(
                        context,
                        title: 'Vendors & Orders',
                        icon: Icons.apartment_rounded,
                        color: Colors.purple,
                        onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const SuppliersScreen())),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      _buildServicePill(
                        context,
                        title: 'CA Tax Reports',
                        icon: Icons.bar_chart_rounded,
                        color: Colors.teal,
                        onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const ReportsScreen())),
                      ),
                      const SizedBox(width: 10),
                      _buildServicePill(
                        context,
                        title: 'Store Settings',
                        icon: Icons.storefront_rounded,
                        color: Colors.indigo,
                        onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const ProfileScreen())),
                      ),
                    ],
                  ),
                ],
              ),

              const SizedBox(height: 26),

              // 4. Smart Low Stock Alert Cards with Visual Progress
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Expanded(
                    child: Row(
                      children: [
                        Icon(Icons.inventory_2_rounded, size: 18, color: AppColors.warning),
                        SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            'Attention Needed (Low Stock)',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: AppColors.textPrimary),
                          ),
                        ),
                      ],
                    ),
                  ),
                  TextButton(
                    onPressed: () => widget.onNavigateTab?.call(2),
                    child: const Text('View All', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                  ),
                ],
              ),
              const SizedBox(height: 8),

              if (inventory.isLoading)
                const Center(child: Padding(padding: EdgeInsets.all(20), child: CircularProgressIndicator()))
              else if (lowStockList.isEmpty)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: AppColors.cardBorder),
                    boxShadow: AppColors.softShadow,
                  ),
                  child: const Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(Icons.check_circle_rounded, color: AppColors.success, size: 20),
                      SizedBox(width: 8),
                      Flexible(
                        child: Text(
                          'All medicines are sufficiently in stock! 👍',
                          style: TextStyle(color: AppColors.textSecondary, fontWeight: FontWeight.w600, fontSize: 13),
                        ),
                      ),
                    ],
                  ),
                )
              else
                ...lowStockList.take(3).map((med) => _buildLowStockCard(context, med, billing)),

              const SizedBox(height: 16),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildModernKpiCard({
    required String title,
    required String value,
    required String trend,
    required bool isPositiveTrend,
    required IconData icon,
    required Color color,
    required Color bgColor,
    VoidCallback? onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(18),
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: AppColors.cardBorder),
          boxShadow: AppColors.cardShadow,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(color: bgColor, borderRadius: BorderRadius.circular(12)),
                  child: Icon(icon, color: color, size: 20),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(
                    color: isPositiveTrend ? AppColors.successBg : AppColors.warningBg,
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(
                    isPositiveTrend ? '▲' : '▼',
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.bold,
                      color: isPositiveTrend ? AppColors.success : AppColors.warning,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Text(
              value,
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: AppColors.textPrimary, letterSpacing: -0.3),
            ),
            const SizedBox(height: 2),
            Text(
              title,
              style: const TextStyle(fontSize: 12, color: AppColors.textMuted, fontWeight: FontWeight.w500),
            ),
            const SizedBox(height: 4),
            Text(
              trend,
              style: TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.bold,
                color: isPositiveTrend ? AppColors.success : AppColors.warning,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildServicePill(
    BuildContext context, {
    required String title,
    required IconData icon,
    required Color color,
    required VoidCallback onTap,
  }) {
    return Expanded(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 12),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: AppColors.cardBorder),
            boxShadow: AppColors.softShadow,
          ),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(9),
                decoration: BoxDecoration(
                  color: color.withValues(alpha: 0.12),
                  shape: BoxShape.circle,
                ),
                child: Icon(icon, color: color, size: 20),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildLowStockCard(BuildContext context, MedicineModel med, BillingProvider billing) {
    final alertThreshold = med.minStockAlert > 0 ? med.minStockAlert : 15;
    final ratio = (med.stock / alertThreshold).clamp(0.0, 1.0);

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.cardBorder),
        boxShadow: AppColors.softShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: AppColors.errorBg,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(Icons.warning_amber_rounded, color: AppColors.error, size: 18),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(med.name, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
                    Text(
                      'Batch: ${med.batchNumber ?? "-"} • Exp: ${med.expiryDate ?? "-"}',
                      style: const TextStyle(fontSize: 11, color: AppColors.textSecondary),
                    ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: AppColors.errorBg,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  '${med.stock} left',
                  style: const TextStyle(color: AppColors.error, fontWeight: FontWeight.w900, fontSize: 12),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          // Stock Progress Indicator
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: ratio,
              minHeight: 5,
              backgroundColor: Colors.grey.shade100,
              valueColor: AlwaysStoppedAnimation<Color>(
                ratio < 0.4 ? AppColors.error : AppColors.warning,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

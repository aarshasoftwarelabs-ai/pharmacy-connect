import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../../core/constants/app_colors.dart';
import '../../core/api/api_endpoints.dart';
import '../../core/api/api_service.dart';
import '../../models/medicine_model.dart';
import '../../providers/billing_provider.dart';
import '../../providers/inventory_provider.dart';
import '../../providers/auth_provider.dart';
import '../../core/services/barcode_medicine_service.dart';
import '../../core/services/whatsapp_share_service.dart';
import '../../widgets/subscription_renewal_modal.dart';
import '../billing/camera_barcode_scanner_screen.dart';
import 'live_box_scanner_screen.dart';

class InventoryScreen extends StatelessWidget {
  const InventoryScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final inventory = context.watch<InventoryProvider>();
    final billing = context.watch<BillingProvider>();
    final currency = NumberFormat.currency(
      locale: 'en_IN',
      symbol: '₹',
      decimalDigits: 2,
    );

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Inventory & Stock',
              style: TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.w900,
                color: AppColors.textPrimary,
                letterSpacing: -0.4,
              ),
            ),
            Row(
              children: [
                Container(
                  width: 6,
                  height: 6,
                  decoration: const BoxDecoration(
                    shape: BoxShape.circle,
                    color: Color(0xFF10B981),
                  ),
                ),
                const SizedBox(width: 5),
                const Text(
                  'Live Cloud Synced',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF059669),
                  ),
                ),
              ],
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: Badge(
              isLabelVisible: inventory.lowStockCount > 0,
              label: Text('${inventory.lowStockCount}'),
              backgroundColor: const Color(0xFFD97706),
              child: const Icon(
                Icons.menu_book_rounded,
                color: Color(0xFFD97706),
              ),
            ),
            tooltip: 'Shortage Book (કમી-બુક)',
            onPressed: () => _showShortageBookSheet(context, inventory),
          ),
          IconButton(
            icon: const Icon(Icons.gavel_rounded, color: Color(0xFFDC2626)),
            tooltip: 'Schedule H1 Statutory Register',
            onPressed: () => _showScheduleH1RegisterSheet(context, inventory),
          ),
          IconButton(
            icon: const Icon(
              Icons.refresh_rounded,
              color: AppColors.textPrimary,
            ),
            tooltip: 'Reload Inventory',
            onPressed: () => inventory.fetchMedicines(),
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: Column(
        children: [
          // KPI Metric Glance Bar
          _buildKpiBar(context, inventory),

          // Search Box Container
          Container(
            color: Colors.white,
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
            child: Container(
              decoration: BoxDecoration(
                color: const Color(0xFFF1F5F9),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: TextField(
                onChanged: inventory.setSearchQuery,
                style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                ),
                decoration: InputDecoration(
                  hintText: 'Search medicine, generic, or barcode...',
                  hintStyle: const TextStyle(
                    fontSize: 13,
                    color: AppColors.textMuted,
                    fontWeight: FontWeight.normal,
                  ),
                  prefixIcon: const Icon(
                    Icons.search_rounded,
                    color: AppColors.primary,
                    size: 22,
                  ),
                  suffixIcon: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (inventory.searchQuery.isNotEmpty)
                        IconButton(
                          icon: const Icon(
                            Icons.close_rounded,
                            size: 18,
                            color: AppColors.textMuted,
                          ),
                          onPressed: () => inventory.setSearchQuery(''),
                        ),
                      IconButton(
                        icon: const Icon(
                          Icons.qr_code_scanner_rounded,
                          color: AppColors.primary,
                        ),
                        tooltip: 'Scan Barcode with Camera',
                        onPressed: () async {
                          final allowed = await SubscriptionRenewalModal.guardWriteAccess(
                            context,
                            featureName: 'Camera Barcode Scanner',
                          );
                          if (!allowed || !context.mounted) return;
                          final code =
                              await CameraBarcodeScannerScreen.scanCode(
                                context,
                              );
                          if (code != null && code.trim().isNotEmpty) {
                            final cleanCode = code.trim();
                            final match = inventory.findByBarcode(cleanCode);
                            if (match != null) {
                              inventory.setSearchQuery(match.name);
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(
                                    content: Text(
                                      '✓ Found: ${match.name} (Stock: ${match.stock} Units)',
                                    ),
                                    backgroundColor: const Color(0xFF0D9488),
                                  ),
                                );
                              }
                            } else {
                              // Barcode not in inventory! Look up and open Add Medicine Sheet with auto-filled details!
                              final autoData =
                                  await BarcodeMedicineService.lookup(
                                    cleanCode,
                                  );
                              if (context.mounted) {
                                _showAddMedicineSheet(
                                  context,
                                  initialData: autoData,
                                );
                              }
                            }
                          }
                        },
                      ),
                    ],
                  ),
                  border: InputBorder.none,
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 12,
                  ),
                ),
              ),
            ),
          ),

          // Medicine Inventory List
          Expanded(
            child: inventory.isLoading
                ? const Center(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        CircularProgressIndicator(color: AppColors.primary),
                        SizedBox(height: 12),
                        Text(
                          'Syncing inventory from cloud...',
                          style: TextStyle(
                            fontSize: 13,
                            color: AppColors.textSecondary,
                          ),
                        ),
                      ],
                    ),
                  )
                : RefreshIndicator(
                    onRefresh: () => inventory.fetchMedicines(),
                    color: AppColors.primary,
                    child: inventory.medicines.isEmpty
                        ? Center(
                            child: SingleChildScrollView(
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: const EdgeInsets.all(28.0),
                              child: Column(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Container(
                                    width: 76,
                                    height: 76,
                                    decoration: BoxDecoration(
                                      color: inventory.errorMessage != null
                                          ? const Color(0xFFFEE2E2)
                                          : const Color(0xFFF1F5F9),
                                      shape: BoxShape.circle,
                                    ),
                                    child: Icon(
                                      inventory.errorMessage != null
                                          ? Icons.cloud_off_rounded
                                          : Icons.inventory_2_outlined,
                                      size: 38,
                                      color: inventory.errorMessage != null
                                          ? AppColors.error
                                          : AppColors.textMuted,
                                    ),
                                  ),
                                  const SizedBox(height: 16),
                                  Text(
                                    inventory.errorMessage ??
                                        (inventory.searchQuery.isEmpty
                                            ? 'No medicines in inventory'
                                            : 'No medicines matching "${inventory.searchQuery}"'),
                                    textAlign: TextAlign.center,
                                    style: TextStyle(
                                      fontSize: 14,
                                      color: inventory.errorMessage != null
                                          ? AppColors.error
                                          : AppColors.textSecondary,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                  const SizedBox(height: 16),
                                  ElevatedButton.icon(
                                    onPressed: () => inventory.fetchMedicines(),
                                    icon: const Icon(
                                      Icons.refresh_rounded,
                                      size: 18,
                                    ),
                                    label: const Text('Reload Real Inventory'),
                                    style: ElevatedButton.styleFrom(
                                      backgroundColor: AppColors.primary,
                                      foregroundColor: Colors.white,
                                      shape: RoundedRectangleBorder(
                                        borderRadius: BorderRadius.circular(12),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          )
                        : ListView.separated(
                            padding: const EdgeInsets.fromLTRB(16, 12, 16, 84),
                            itemCount: inventory.medicines.length,
                            separatorBuilder: (context, index) =>
                                const SizedBox(height: 12),
                            itemBuilder: (context, index) {
                              final med = inventory.medicines[index];
                              return _buildMedicineCard(
                                context: context,
                                med: med,
                                currency: currency,
                                billing: billing,
                                inventory: inventory,
                              );
                            },
                          ),
                  ),
          ),
        ],
      ),
      floatingActionButton: Container(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(30),
          gradient: const LinearGradient(
            colors: [Color(0xFF0D9488), Color(0xFF059669)],
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
          boxShadow: [
            BoxShadow(
              color: AppColors.primary.withValues(alpha: 0.38),
              blurRadius: 16,
              offset: const Offset(0, 6),
            ),
          ],
        ),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            borderRadius: BorderRadius.circular(30),
            onTap: () => _showAddMedicineSheet(context),
            child: const Padding(
              padding: EdgeInsets.symmetric(horizontal: 18, vertical: 12),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.add_circle_rounded, color: Colors.white, size: 20),
                  SizedBox(width: 8),
                  Text(
                    'Add Medicine',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 14,
                      fontWeight: FontWeight.bold,
                      letterSpacing: 0.2,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  // Modern KPI Glance Strip
  Widget _buildKpiBar(BuildContext context, InventoryProvider inventory) {
    return Container(
      color: Colors.white,
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
      child: Column(
        children: [
          Row(
            children: [
              Expanded(
                child: _buildKpiCard(
                  title: 'Medicines',
                  value: '${inventory.allMedicines.length}',
                  icon: Icons.medication_rounded,
                  color: AppColors.primary,
                  bgColor: const Color(0xFFF0FDFA),
                  borderColor: const Color(0xFFCCFBF1),
                  onTap: () => inventory.setSelectedCategory('All'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _buildKpiCard(
                  title: 'Total Units',
                  value: '${inventory.totalStockCount}',
                  icon: Icons.inventory_2_rounded,
                  color: const Color(0xFF2563EB),
                  bgColor: const Color(0xFFEFF6FF),
                  borderColor: const Color(0xFFDBEAFE),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: _buildKpiCard(
                  title: 'Low Stock',
                  value: '${inventory.lowStockCount}',
                  icon: Icons.warning_amber_rounded,
                  color: inventory.lowStockCount > 0
                      ? const Color(0xFFD97706)
                      : AppColors.textMuted,
                  bgColor: inventory.lowStockCount > 0
                      ? const Color(0xFFFFFBEB)
                      : const Color(0xFFF8FAFC),
                  borderColor: inventory.lowStockCount > 0
                      ? const Color(0xFFFDE68A)
                      : const Color(0xFFE2E8F0),
                  onTap: () => _showShortageBookSheet(context, inventory),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _buildKpiCard(
                  title: 'Near Expiry',
                  value: '${inventory.nearExpiryCount}',
                  icon: Icons.event_busy_rounded,
                  color: inventory.nearExpiryCount > 0
                      ? const Color(0xFFDC2626)
                      : AppColors.textMuted,
                  bgColor: inventory.nearExpiryCount > 0
                      ? const Color(0xFFFEF2F2)
                      : const Color(0xFFF8FAFC),
                  borderColor: inventory.nearExpiryCount > 0
                      ? const Color(0xFFFECACA)
                      : const Color(0xFFE2E8F0),
                  onTap: () => _showNearExpirySheet(context, inventory),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildKpiCard({
    required String title,
    required String value,
    required IconData icon,
    required Color color,
    required Color bgColor,
    required Color borderColor,
    VoidCallback? onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: bgColor,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: borderColor, width: 1.1),
        ),
        child: Row(
          children: [
            Icon(icon, size: 18, color: color),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: color,
                ),
              ),
            ),
            const SizedBox(width: 6),
            Text(
              value,
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w800,
                color: color == AppColors.textMuted
                    ? AppColors.textPrimary
                    : color,
                letterSpacing: -0.3,
              ),
            ),
          ],
        ),
      ),
    );
  }

  // Modern Medicine Card
  Widget _buildMedicineCard({
    required BuildContext context,
    required MedicineModel med,
    required NumberFormat currency,
    required BillingProvider billing,
    required InventoryProvider inventory,
  }) {
    final cartIndex = billing.cartItems.indexWhere(
      (item) => item.medicine.id == med.id,
    );
    final inCartQty = cartIndex >= 0
        ? billing.cartItems[cartIndex].quantity
        : 0;
    final isLow = med.isLowStock;
    final isOut = med.isOutOfStock;

    final iconData = _getCategoryIcon(med.category);
    final iconColor = _getCategoryColor(med.category);

    final bool hasValidDiscount = med.mrp > med.sellingPrice && med.mrp > 0;
    final int discountPct = hasValidDiscount
        ? (((med.mrp - med.sellingPrice) / med.mrp) * 100).round()
        : 0;

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: isOut
              ? const Color(0xFFFCA5A5)
              : isLow
              ? const Color(0xFFFCD34D)
              : const Color(0xFFE2E8F0),
          width: isLow || isOut ? 1.4 : 1.0,
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.03),
            blurRadius: 10,
            offset: const Offset(0, 3),
          ),
        ],
      ),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: () => _showMedicineDetailSheet(
            context,
            med,
            currency,
            inventory,
            billing,
          ),
          child: Padding(
            padding: const EdgeInsets.all(14.0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Top Row: Avatar Icon + Title & Generic + Stock Pill
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Category Icon Avatar
                    Container(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        color: iconColor.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(13),
                      ),
                      child: Icon(iconData, color: iconColor, size: 22),
                    ),
                    const SizedBox(width: 12),
                    // Medicine Title, Generic & Manufacturer
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Flexible(
                                child: Text(
                                  med.name,
                                  style: const TextStyle(
                                    fontSize: 15.5,
                                    fontWeight: FontWeight.w800,
                                    color: AppColors.textPrimary,
                                    letterSpacing: -0.2,
                                  ),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              if (med.strength != null &&
                                  med.strength!.isNotEmpty) ...[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 1.5,
                                  ),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFFEFF6FF),
                                    borderRadius: BorderRadius.circular(6),
                                    border: Border.all(
                                      color: const Color(0xFF93C5FD),
                                    ),
                                  ),
                                  child: Text(
                                    med.strength!,
                                    style: const TextStyle(
                                      fontSize: 10,
                                      fontWeight: FontWeight.bold,
                                      color: Color(0xFF1D4ED8),
                                    ),
                                  ),
                                ),
                              ],
                              if (med.isScheduleH1) ...[
                                const SizedBox(width: 4),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 5,
                                    vertical: 1.5,
                                  ),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFFFEF2F2),
                                    borderRadius: BorderRadius.circular(4),
                                    border: Border.all(
                                      color: const Color(0xFFFECACA),
                                    ),
                                  ),
                                  child: const Text(
                                    'H1 Rx',
                                    style: TextStyle(
                                      fontSize: 9,
                                      fontWeight: FontWeight.bold,
                                      color: Color(0xFFDC2626),
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                          if (med.genericName != null &&
                              med.genericName!.trim().isNotEmpty) ...[
                            const SizedBox(height: 2),
                            Text(
                              med.genericName!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w500,
                                color: AppColors.textSecondary,
                              ),
                            ),
                          ],
                          const SizedBox(height: 5),
                          Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            children: [
                              if (med.manufacturer != null &&
                                  med.manufacturer!.trim().isNotEmpty)
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFFF1F5F9),
                                    borderRadius: BorderRadius.circular(6),
                                    border: Border.all(
                                      color: const Color(0xFFE2E8F0),
                                    ),
                                  ),
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      const Icon(
                                        Icons.apartment_rounded,
                                        size: 10,
                                        color: AppColors.textMuted,
                                      ),
                                      const SizedBox(width: 3),
                                      Text(
                                        med.manufacturer!,
                                        style: const TextStyle(
                                          fontSize: 10.5,
                                          fontWeight: FontWeight.w600,
                                          color: AppColors.textSecondary,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              if (med.category != null &&
                                  med.category!.isNotEmpty &&
                                  med.category != 'General')
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: iconColor.withValues(alpha: 0.08),
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                  child: Text(
                                    med.category!,
                                    style: TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w600,
                                      color: iconColor,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    // Stock Status Badge
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 9,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        color: isOut
                            ? const Color(0xFFFEF2F2)
                            : isLow
                            ? const Color(0xFFFFFBEB)
                            : const Color(0xFFECFDF5),
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(
                          color: isOut
                              ? const Color(0xFFFECACA)
                              : isLow
                              ? const Color(0xFFFDE68A)
                              : const Color(0xFFA7F3D0),
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            width: 6,
                            height: 6,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: isOut
                                  ? AppColors.error
                                  : isLow
                                  ? AppColors.warning
                                  : AppColors.success,
                            ),
                          ),
                          const SizedBox(width: 5),
                          Text(
                            isOut
                                ? 'Out of Stock'
                                : isLow
                                ? 'Low: ${med.stock}'
                                : '${med.stock} in Stock',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: isOut
                                  ? AppColors.error
                                  : isLow
                                  ? AppColors.warning
                                  : const Color(0xFF065F46),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),

                // Barcode / Batch / Mfg / Expiry micro row (if available)
                if ((med.barcode != null && med.barcode!.isNotEmpty) ||
                    (med.batchNumber != null && med.batchNumber!.isNotEmpty) ||
                    (med.mfgDate != null && med.mfgDate!.isNotEmpty) ||
                    (med.expiryDate != null && med.expiryDate!.isNotEmpty)) ...[
                  const SizedBox(height: 10),
                  Wrap(
                    crossAxisAlignment: WrapCrossAlignment.center,
                    spacing: 8,
                    runSpacing: 4,
                    children: [
                      if (med.barcode != null && med.barcode!.isNotEmpty)
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(
                              Icons.qr_code_2_rounded,
                              size: 13,
                              color: AppColors.textMuted,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              med.barcode!,
                              style: const TextStyle(
                                fontSize: 11,
                                color: AppColors.textMuted,
                                fontFamily: 'monospace',
                              ),
                            ),
                          ],
                        ),
                      if (med.batchNumber != null &&
                          med.batchNumber!.isNotEmpty)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            color: const Color(0xFFF0FDFA),
                            borderRadius: BorderRadius.circular(6),
                            border: Border.all(color: const Color(0xFFCCFBF1)),
                          ),
                          child: Text(
                            'B: ${med.batchNumber}',
                            style: const TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF0F766E),
                            ),
                          ),
                        ),
                      if (med.mfgDate != null && med.mfgDate!.isNotEmpty)
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(
                              Icons.build_circle_outlined,
                              size: 12,
                              color: AppColors.textMuted,
                            ),
                            const SizedBox(width: 3),
                            Text(
                              'Mfg: ${med.mfgDate}',
                              style: const TextStyle(
                                fontSize: 11,
                                color: AppColors.textMuted,
                              ),
                            ),
                          ],
                        ),
                      if (med.expiryDate != null &&
                          med.expiryDate!.isNotEmpty) ...[
                        Builder(
                          builder: (_) {
                            final days = InventoryProvider.getDaysUntilExpiry(
                              med.expiryDate,
                            );
                            final isExpired = days != null && days < 0;
                            final isCritical =
                                days != null && days >= 0 && days <= 30;
                            final isWarning =
                                days != null && days > 30 && days <= 90;
                            final expColor = isExpired
                                ? const Color(0xFFDC2626)
                                : isCritical
                                ? const Color(0xFFDC2626)
                                : isWarning
                                ? const Color(0xFFD97706)
                                : const Color(0xFF15803D);

                            return Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  isExpired || isCritical
                                      ? Icons.warning_amber_rounded
                                      : Icons.event_outlined,
                                  size: 12,
                                  color: expColor,
                                ),
                                const SizedBox(width: 3),
                                Text(
                                  isExpired
                                      ? 'Expired (${-days}d ago)'
                                      : isCritical
                                      ? 'Exp in ${days}d (Return Soon!)'
                                      : isWarning
                                      ? 'Exp: ${med.expiryDate} (${days}d)'
                                      : 'Exp: ${med.expiryDate}',
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: isExpired || isCritical
                                        ? FontWeight.bold
                                        : FontWeight.w600,
                                    color: expColor,
                                  ),
                                ),
                              ],
                            );
                          },
                        ),
                      ],
                    ],
                  ),
                ],

                const SizedBox(height: 10),
                const Divider(height: 1, color: Color(0xFFF1F5F9)),
                const SizedBox(height: 10),

                // Bottom Row: Price & POS Action
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    // Price Area
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (hasValidDiscount)
                          Row(
                            children: [
                              Text(
                                currency.format(med.mrp),
                                style: const TextStyle(
                                  fontSize: 11.5,
                                  color: AppColors.textMuted,
                                  decoration: TextDecoration.lineThrough,
                                ),
                              ),
                              const SizedBox(width: 6),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 5,
                                  vertical: 1,
                                ),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFDCFCE7),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: Text(
                                  '$discountPct% OFF',
                                  style: const TextStyle(
                                    fontSize: 9.5,
                                    fontWeight: FontWeight.w700,
                                    color: Color(0xFF15803D),
                                  ),
                                ),
                              ),
                            ],
                          )
                        else
                          const Text(
                            'Selling Price',
                            style: TextStyle(
                              fontSize: 10,
                              color: AppColors.textMuted,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        Text(
                          currency.format(med.sellingPrice),
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w900,
                            color: AppColors.primaryDark,
                            letterSpacing: -0.4,
                          ),
                        ),
                      ],
                    ),

                    // POS Action Button / Stepper
                    if (inCartQty > 0)
                      Container(
                        decoration: BoxDecoration(
                          color: const Color(0xFFF0FDFA),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFF99F6E4)),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            InkWell(
                              onTap: () =>
                                  billing.updateQuantity(med.id, inCartQty - 1),
                              borderRadius: const BorderRadius.horizontal(
                                left: Radius.circular(9),
                              ),
                              child: const Padding(
                                padding: EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 6,
                                ),
                                child: Icon(
                                  Icons.remove_rounded,
                                  size: 16,
                                  color: AppColors.primary,
                                ),
                              ),
                            ),
                            Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                              ),
                              child: Text(
                                '$inCartQty in POS',
                                style: const TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w800,
                                  color: AppColors.primaryDark,
                                ),
                              ),
                            ),
                            InkWell(
                              onTap: med.stock > inCartQty
                                  ? () => billing.updateQuantity(
                                      med.id,
                                      inCartQty + 1,
                                    )
                                  : null,
                              borderRadius: const BorderRadius.horizontal(
                                right: Radius.circular(9),
                              ),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 6,
                                ),
                                child: Icon(
                                  Icons.add_rounded,
                                  size: 16,
                                  color: med.stock > inCartQty
                                      ? AppColors.primary
                                      : AppColors.textMuted,
                                ),
                              ),
                            ),
                          ],
                        ),
                      )
                    else
                      Container(
                        decoration: BoxDecoration(
                          gradient: isOut
                              ? null
                              : const LinearGradient(
                                  colors: [
                                    AppColors.primary,
                                    Color(0xFF0F766E),
                                  ],
                                  begin: Alignment.topLeft,
                                  end: Alignment.bottomRight,
                                ),
                          color: isOut ? const Color(0xFFF1F5F9) : null,
                          borderRadius: BorderRadius.circular(11),
                          boxShadow: isOut
                              ? null
                              : [
                                  BoxShadow(
                                    color: AppColors.primary.withValues(
                                      alpha: 0.28,
                                    ),
                                    blurRadius: 8,
                                    offset: const Offset(0, 3),
                                  ),
                                ],
                        ),
                        child: Material(
                          color: Colors.transparent,
                          child: InkWell(
                            borderRadius: BorderRadius.circular(11),
                            onTap: isOut
                                ? null
                                : () {
                                    billing.addToCart(med);
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(
                                        content: Row(
                                          children: [
                                            const Icon(
                                              Icons.check_circle_rounded,
                                              color: Colors.white,
                                              size: 18,
                                            ),
                                            const SizedBox(width: 8),
                                            Expanded(
                                              child: Text(
                                                '${med.name} added to POS bill',
                                                overflow: TextOverflow.ellipsis,
                                              ),
                                            ),
                                          ],
                                        ),
                                        backgroundColor: AppColors.primaryDark,
                                        behavior: SnackBarBehavior.floating,
                                        shape: RoundedRectangleBorder(
                                          borderRadius: BorderRadius.circular(
                                            10,
                                          ),
                                        ),
                                        duration: const Duration(
                                          milliseconds: 900,
                                        ),
                                      ),
                                    );
                                  },
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 8,
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    Icons.add_shopping_cart_rounded,
                                    size: 15,
                                    color: isOut
                                        ? AppColors.textMuted
                                        : Colors.white,
                                  ),
                                  const SizedBox(width: 6),
                                  Text(
                                    isOut ? 'Unavailable' : 'Add to POS',
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w700,
                                      color: isOut
                                          ? AppColors.textMuted
                                          : Colors.white,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  // Quick Detail & Stock Adjustment Modal
  void _showMedicineDetailSheet(
    BuildContext context,
    MedicineModel med,
    NumberFormat currency,
    InventoryProvider inventory,
    BillingProvider billing,
  ) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Grab handle
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: Colors.grey.shade300,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              const SizedBox(height: 16),

              // Title Row
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    width: 50,
                    height: 50,
                    decoration: BoxDecoration(
                      color: _getCategoryColor(med.category)
                          .withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(15),
                    ),
                    child: Icon(
                      _getCategoryIcon(med.category),
                      color: _getCategoryColor(med.category),
                      size: 26,
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          med.name,
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w800,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        if (med.genericName != null &&
                            med.genericName!.isNotEmpty)
                          Text(
                            med.genericName!,
                            style: const TextStyle(
                              fontSize: 13,
                              color: AppColors.textSecondary,
                            ),
                          ),
                        if (med.manufacturer != null &&
                            med.manufacturer!.isNotEmpty)
                          Text(
                            'Manufacturer: ${med.manufacturer!}',
                            style: const TextStyle(
                              fontSize: 12,
                              color: AppColors.textMuted,
                            ),
                          ),
                      ],
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close_rounded),
                    onPressed: () => Navigator.pop(ctx),
                  ),
                ],
              ),
              const SizedBox(height: 18),
              const Divider(height: 1),
              const SizedBox(height: 14),

              // Key Specs Grid
              Row(
                children: [
                  Expanded(
                    child: _buildDetailStatBox(
                      'Selling Price',
                      currency.format(med.sellingPrice),
                      const Color(0xFF0F766E),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _buildDetailStatBox(
                      'MRP',
                      med.mrp > 0 ? currency.format(med.mrp) : 'N/A',
                      AppColors.textSecondary,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _buildDetailStatBox(
                      'Stock Units',
                      '${med.stock}',
                      med.isLowStock ? AppColors.warning : AppColors.success,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),

              // Quick Stock Adjust Row
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: const Color(0xFFF8FAFC),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Quick Stock Adjustment',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        _buildQuickAddChip(ctx, inventory, med, -5, '-5'),
                        const SizedBox(width: 6),
                        _buildQuickAddChip(ctx, inventory, med, 5, '+5'),
                        const SizedBox(width: 6),
                        _buildQuickAddChip(ctx, inventory, med, 10, '+10'),
                        const SizedBox(width: 6),
                        _buildQuickAddChip(ctx, inventory, med, 25, '+25'),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 18),

              // Add to POS button
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  onPressed: med.stock <= 0
                      ? null
                      : () {
                          billing.addToCart(med);
                          Navigator.pop(ctx);
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text('${med.name} added to POS bill'),
                              backgroundColor: AppColors.primary,
                            ),
                          );
                        },
                  icon: const Icon(Icons.add_shopping_cart_rounded, size: 18),
                  label: const Text(
                    'Add to POS Cart',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.primary,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildDetailStatBox(String label, String value, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: const Color(0xFFF1F5F9),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: const TextStyle(fontSize: 10, color: AppColors.textMuted),
          ),
          const SizedBox(height: 2),
          Text(
            value,
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w800,
              color: color,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildQuickAddChip(
    BuildContext ctx,
    InventoryProvider inventory,
    MedicineModel med,
    int delta,
    String label,
  ) {
    return Expanded(
      child: OutlinedButton(
        onPressed: () async {
          final allowed = await SubscriptionRenewalModal.guardWriteAccess(
            ctx,
            featureName: 'Stock Adjustment',
          );
          if (!allowed || !ctx.mounted) return;
          await inventory.updateMedicineStock(
            medicineId: med.id,
            addedUnits: delta,
          );
          if (ctx.mounted) {
            Navigator.pop(ctx);
          }
        },
        style: OutlinedButton.styleFrom(
          padding: const EdgeInsets.symmetric(vertical: 6),
          side: const BorderSide(color: Color(0xFFCBD5E1)),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          backgroundColor: Colors.white,
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w700,
            color: delta < 0 ? AppColors.error : AppColors.primaryDark,
          ),
        ),
      ),
    );
  }

  IconData _getCategoryIcon(String? category) {
    if (category == null) return Icons.medication_rounded;
    final cat = category.toLowerCase();
    if (cat.contains('analgesic') || cat.contains('pain')) {
      return Icons.healing_rounded;
    }
    if (cat.contains('antibiotic')) return Icons.biotech_rounded;
    if (cat.contains('antacid') || cat.contains('gastro')) {
      return Icons.health_and_safety_rounded;
    }
    if (cat.contains('antihistamine') ||
        cat.contains('cold') ||
        cat.contains('cough')) {
      return Icons.air_rounded;
    }
    return Icons.medication_rounded;
  }

  Color _getCategoryColor(String? category) {
    if (category == null) return AppColors.primary;
    final cat = category.toLowerCase();
    if (cat.contains('analgesic')) return const Color(0xFF2563EB);
    if (cat.contains('antibiotic')) return const Color(0xFF059669);
    if (cat.contains('antacid')) return const Color(0xFFD97706);
    if (cat.contains('antihistamine')) return const Color(0xFF7C3AED);
    return AppColors.primary;
  }

  Future<void> _showAddMedicineSheet(
    BuildContext context, {
    ScannedMedicineData? initialData,
  }) async {
    final allowed = await SubscriptionRenewalModal.guardWriteAccess(
      context,
      featureName: 'Add Medicine',
    );
    if (!allowed || !context.mounted) return;
    final nameCtrl = TextEditingController(text: initialData?.name ?? '');
    final genericCtrl = TextEditingController(
      text: initialData?.genericName ?? '',
    );
    final strengthCtrl = TextEditingController(
      text: initialData?.strength ?? '',
    );
    final mfgCtrl = TextEditingController(
      text: initialData?.manufacturer ?? '',
    );
    final categoryCtrl = TextEditingController(
      text: initialData?.category ?? 'General',
    );
    final mrpCtrl = TextEditingController(
      text: (initialData != null && initialData.mrp > 0)
          ? initialData.mrp.toStringAsFixed(2)
          : '',
    );
    final spCtrl = TextEditingController(
      text: (initialData != null && initialData.sellingPrice > 0)
          ? initialData.sellingPrice.toStringAsFixed(2)
          : '',
    );
    final stockCtrl = TextEditingController(
      text: initialData != null ? initialData.stock.toString() : '10',
    );
    final freeSchemeCtrl = TextEditingController(text: '0');
    final purchasePriceCtrl = TextEditingController(text: '');
    final barcodeCtrl = TextEditingController(text: initialData?.barcode ?? '');
    final batchCtrl = TextEditingController(
      text: initialData?.batchNumber ?? '',
    );
    final mfgDateCtrl = TextEditingController(text: initialData?.mfgDate ?? '');
    final expiryCtrl = TextEditingController(
      text: (initialData != null && initialData.expiryDate.isNotEmpty)
          ? initialData.expiryDate
          : '12/2028',
    );
    final hsnCtrl = TextEditingController();
    double selectedGstRate = 5.0;
    bool isAutoFilling = false;
    String? autofillHint;
    bool isAiAutofill = false;
    String? photoScanHint;
    bool photoScanIsError = false;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setSheetState) {
            void applyAutoFill(ScannedMedicineData data) {
              setSheetState(() {
                nameCtrl.text = data.name;
                if (data.genericName != null && data.genericName!.isNotEmpty) {
                  genericCtrl.text = data.genericName!;
                }
                if (data.strength != null && data.strength!.isNotEmpty) {
                  strengthCtrl.text = data.strength!;
                }
                categoryCtrl.text = data.category;
                if (data.manufacturer != null &&
                    data.manufacturer!.isNotEmpty) {
                  mfgCtrl.text = data.manufacturer!;
                }
                mrpCtrl.text = data.mrp > 0
                    ? data.mrp.toStringAsFixed(2)
                    : mrpCtrl.text;
                spCtrl.text = data.sellingPrice > 0
                    ? data.sellingPrice.toStringAsFixed(2)
                    : spCtrl.text;
                stockCtrl.text = data.stock.toString();
                barcodeCtrl.text = data.barcode;
                if (data.batchNumber != null && data.batchNumber!.isNotEmpty) {
                  batchCtrl.text = data.batchNumber!;
                }
                if (data.mfgDate != null && data.mfgDate!.isNotEmpty) {
                  mfgDateCtrl.text = data.mfgDate!;
                }
                if (data.expiryDate.isNotEmpty) {
                  expiryCtrl.text = data.expiryDate;
                }
              });
            }

            Future<void> openLiveBoxScanner() async {
              final allowed = await SubscriptionRenewalModal.guardWriteAccess(
                ctx,
                featureName: 'Medicine Box OCR Scanner',
              );
              if (!allowed || !ctx.mounted) return;
              final ocr = await LiveBoxScannerScreen.scan(ctx);
              if (!ctx.mounted) return;
              if (ocr == null || !ocr.hasRealData) {
                if (ocr != null) {
                  setSheetState(() {
                    photoScanIsError = true;
                    photoScanHint = 'No readable details locked. Try pointing live camera closer.';
                  });
                }
                return;
              }

              final foundSummary = <String>[];
              if (ocr.medicineName != null &&
                  ocr.medicineName!.trim().isNotEmpty &&
                  ocr.medicineName!.trim() != 'Scanned Medicine') {
                if (nameCtrl.text.trim().isEmpty) {
                  nameCtrl.text = ocr.medicineName!.trim();
                }
                foundSummary.add('Name: ${ocr.medicineName!.trim()}');
              }
              if (ocr.genericName != null &&
                  ocr.genericName!.trim().isNotEmpty &&
                  genericCtrl.text.trim().isEmpty) {
                genericCtrl.text = ocr.genericName!.trim();
              }
              if (ocr.strength != null &&
                  ocr.strength!.trim().isNotEmpty &&
                  strengthCtrl.text.trim().isEmpty) {
                strengthCtrl.text = ocr.strength!.trim();
              }
              if (ocr.manufacturer != null &&
                  ocr.manufacturer!.trim().isNotEmpty &&
                  mfgCtrl.text.trim().isEmpty) {
                mfgCtrl.text = ocr.manufacturer!.trim();
              }
              if (ocr.batchNumber != null &&
                  ocr.batchNumber!.trim().isNotEmpty) {
                batchCtrl.text = ocr.batchNumber!.trim();
                foundSummary.add('Batch: ${batchCtrl.text}');
              }
              if (ocr.mfgDate != null && ocr.mfgDate!.trim().isNotEmpty) {
                mfgDateCtrl.text = ocr.mfgDate!.trim();
                foundSummary.add('Mfg: ${mfgDateCtrl.text}');
              }
              final expText =
                  (ocr.rawExpiry != null && ocr.rawExpiry!.trim().isNotEmpty)
                  ? ocr.rawExpiry!.trim()
                  : (ocr.expiryDate?.trim() ?? '');
              if (expText.isNotEmpty) {
                expiryCtrl.text = expText;
                foundSummary.add('Exp: $expText');
              }
              if (ocr.mrp > 0) {
                mrpCtrl.text = ocr.mrp.toStringAsFixed(2);
                if ((double.tryParse(spCtrl.text.trim()) ?? 0) <= 0) {
                  spCtrl.text = ocr.mrp.toStringAsFixed(2);
                }
                foundSummary.add('MRP: ₹${ocr.mrp.toStringAsFixed(2)}');
              }

              setSheetState(() {
                photoScanIsError = false;
                photoScanHint = '✓ Live Scanned: ${foundSummary.join(' • ')}';
              });
            }

            return Padding(
              padding: EdgeInsets.only(
                top: 20,
                left: 20,
                right: 20,
                bottom: MediaQuery.of(ctx).viewInsets.bottom + 20,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text(
                          'Add New Medicine',
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.bold,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        IconButton(
                          icon: const Icon(Icons.close_rounded),
                          onPressed: () => Navigator.pop(ctx),
                        ),
                      ],
                    ),
                    if (initialData != null || barcodeCtrl.text.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 8,
                        ),
                        decoration: BoxDecoration(
                          color: const Color(0xFFECFDF5),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFFA7F3D0)),
                        ),
                        child: Row(
                          children: [
                            const Icon(
                              Icons.check_circle_rounded,
                              color: Color(0xFF059669),
                              size: 18,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                'Barcode: ${barcodeCtrl.text} (Auto-filled)',
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.bold,
                                  color: Color(0xFF065F46),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 10),
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton.icon(
                        onPressed: openLiveBoxScanner,
                        icon: const Icon(
                          Icons.document_scanner_rounded,
                          size: 18,
                        ),
                        label: const Text(
                          'Live Scan Medicine Box (Batch, Mfg, Exp & MRP)',
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF059669),
                          foregroundColor: Colors.white,
                          elevation: 0,
                          padding: const EdgeInsets.symmetric(
                            vertical: 11,
                            horizontal: 12,
                          ),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                      ),
                    ),
                    if (photoScanHint != null) ...[
                      const SizedBox(height: 7),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 7,
                        ),
                        decoration: BoxDecoration(
                          color: photoScanIsError
                              ? const Color(0xFFFFFBEB)
                              : const Color(0xFFECFDF5),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: photoScanIsError
                                ? const Color(0xFFFDE68A)
                                : const Color(0xFFA7F3D0),
                          ),
                        ),
                        child: Text(
                          photoScanHint!,
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w600,
                            color: photoScanIsError
                                ? const Color(0xFFB45309)
                                : const Color(0xFF047857),
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.center,
                      children: [
                        Expanded(
                          child: TextField(
                            controller: nameCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Medicine Name *',
                              hintText: 'e.g. Telma AM / Dolo 650',
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        SizedBox(
                          height: 48,
                          child: ElevatedButton.icon(
                            onPressed: isAutoFilling
                                ? null
                                : () async {
                                    final query = nameCtrl.text.trim();
                                    if (query.length < 2) {
                                      setSheetState(() {
                                        autofillHint = 'Enter medicine name (2+ chars) for AI Auto-fill.';
                                        isAiAutofill = false;
                                      });
                                      return;
                                    }
                                    setSheetState(() {
                                      isAutoFilling = true;
                                      autofillHint = null;
                                    });
                                    try {
                                      final res = await ApiService.post(
                                        ApiEndpoints.smartAutofill,
                                        {'name': query},
                                      );
                                      if (!ctx.mounted) return;
                                      final body = res.data;
                                      if (res.success &&
                                          body is Map &&
                                          body['found'] == true &&
                                          body['medicine'] is Map) {
                                        final med = Map<String, dynamic>.from(
                                          body['medicine'] as Map,
                                        );
                                        setSheetState(() {
                                          if ((med['genericName'] ?? '')
                                              .toString()
                                              .isNotEmpty) {
                                            genericCtrl.text =
                                                med['genericName'].toString();
                                          }
                                          if ((med['category'] ?? '')
                                              .toString()
                                              .isNotEmpty) {
                                            categoryCtrl.text = med['category']
                                                .toString();
                                          }
                                          if ((med['strength'] ?? '')
                                              .toString()
                                              .isNotEmpty) {
                                            strengthCtrl.text = med['strength']
                                                .toString();
                                          }
                                          if ((med['manufacturer'] ?? '')
                                              .toString()
                                              .isNotEmpty) {
                                            mfgCtrl.text = med['manufacturer']
                                                .toString();
                                          }
                                          if ((med['hsnCode'] ?? '')
                                              .toString()
                                              .isNotEmpty) {
                                            hsnCtrl.text = med['hsnCode']
                                                .toString();
                                          }
                                          final gst = double.tryParse(
                                            (med['gstRate'] ?? '').toString(),
                                          );
                                          if (gst != null &&
                                              [
                                                0.0,
                                                5.0,
                                                12.0,
                                                18.0,
                                              ].contains(gst)) {
                                            selectedGstRate = gst;
                                          }
                                          final ai =
                                              body['aiGenerated'] == true;
                                          isAiAutofill = ai;
                                          autofillHint = ai
                                              ? '✨ AI suggested Salt, Company & GST — verify & enter exact MRP.'
                                              : '✓ Auto-filled from verified catalog. Enter Strip MRP.';
                                        });
                                      } else {
                                        setSheetState(() {
                                          isAiAutofill = false;
                                          autofillHint =
                                              (body is Map
                                                  ? body['message']?.toString()
                                                  : null) ??
                                              res.message ??
                                              'Not found — please enter details manually.';
                                        });
                                      }
                                    } catch (_) {
                                      if (ctx.mounted) {
                                        setSheetState(() {
                                          isAiAutofill = false;
                                          autofillHint = 'Auto-fill unavailable offline. Enter details manually.';
                                        });
                                      }
                                    } finally {
                                      if (ctx.mounted) {
                                        setSheetState(
                                          () => isAutoFilling = false,
                                        );
                                      }
                                    }
                                  },
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF2563EB),
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                              ),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                            ),
                            icon: isAutoFilling
                                ? const SizedBox(
                                    width: 14,
                                    height: 14,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Colors.white,
                                    ),
                                  )
                                : const Icon(
                                    Icons.auto_awesome_rounded,
                                    size: 16,
                                  ),
                            label: Text(
                              isAutoFilling ? '...' : 'AI Fill',
                              style: const TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (autofillHint != null) ...[
                      const SizedBox(height: 8),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 7,
                        ),
                        decoration: BoxDecoration(
                          color: isAiAutofill
                              ? const Color(0xFFFFFBEB)
                              : const Color(0xFFF0FDF4),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: isAiAutofill
                                ? const Color(0xFFFDE68A)
                                : const Color(0xFFBBF7D0),
                          ),
                        ),
                        child: Text(
                          autofillHint!,
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w600,
                            color: isAiAutofill
                                ? const Color(0xFF92400E)
                                : const Color(0xFF166534),
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: genericCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Generic Name',
                              hintText: 'e.g. Paracetamol',
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextField(
                            controller: categoryCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Category',
                              hintText: 'e.g. Analgesics',
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: strengthCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Strength (mg/ml)',
                              hintText: 'e.g. 500 mg',
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextField(
                            controller: mfgCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Manufacturer',
                              hintText: 'e.g. Cipla',
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: stockCtrl,
                            keyboardType: TextInputType.number,
                            onChanged: (_) => setSheetState(() {}),
                            decoration: const InputDecoration(
                              labelText: 'Billed Units *',
                              hintText: '10',
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextField(
                            controller: freeSchemeCtrl,
                            keyboardType: TextInputType.number,
                            onChanged: (_) => setSheetState(() {}),
                            decoration: const InputDecoration(
                              labelText: 'Free Bonus Qty',
                              hintText: '0 (e.g. 1 Free)',
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: batchCtrl,
                            textCapitalization: TextCapitalization.characters,
                            decoration: const InputDecoration(
                              labelText: 'Batch No.',
                              hintText: 'e.g. SAE26057',
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextField(
                            controller: mfgDateCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Mfg (MM/YYYY)',
                              hintText: 'e.g. 07/2026',
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: purchasePriceCtrl,
                            keyboardType: const TextInputType.numberWithOptions(
                              decimal: true,
                            ),
                            onChanged: (_) => setSheetState(() {}),
                            decoration: const InputDecoration(
                              labelText: 'Buy Rate (₹)',
                              hintText: '35.00',
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextField(
                            controller: expiryCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Expiry (MM/YYYY)',
                              hintText: '12/2028',
                            ),
                          ),
                        ),
                      ],
                    ),
                    Builder(
                      builder: (context) {
                        final bUnits = int.tryParse(stockCtrl.text) ?? 0;
                        final fUnits = int.tryParse(freeSchemeCtrl.text) ?? 0;
                        final totUnits = bUnits + fUnits;
                        final pRate =
                            double.tryParse(purchasePriceCtrl.text) ?? 0.0;

                        if (fUnits > 0 && bUnits > 0) {
                          return Padding(
                            padding: const EdgeInsets.only(top: 8),
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 8,
                              ),
                              decoration: BoxDecoration(
                                color: const Color(0xFFFFFBEB),
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(
                                  color: const Color(0xFFFDE68A),
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 5,
                                          vertical: 1.5,
                                        ),
                                        decoration: BoxDecoration(
                                          color: const Color(0xFFD97706),
                                          borderRadius: BorderRadius.circular(
                                            4,
                                          ),
                                        ),
                                        child: const Text(
                                          'SCHEME',
                                          style: TextStyle(
                                            fontSize: 9,
                                            fontWeight: FontWeight.bold,
                                            color: Colors.white,
                                          ),
                                        ),
                                      ),
                                      const SizedBox(width: 6),
                                      Expanded(
                                        child: Text(
                                          '$bUnits Billed + $fUnits Free = $totUnits Total Received',
                                          style: const TextStyle(
                                            fontSize: 11.5,
                                            fontWeight: FontWeight.bold,
                                            color: Color(0xFF92400E),
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  if (pRate > 0) ...[
                                    const SizedBox(height: 3),
                                    Text(
                                      'Effective Landed Cost: ₹${((pRate * bUnits) / totUnits).toStringAsFixed(2)}/unit (Billed: ₹${pRate.toStringAsFixed(2)})',
                                      style: const TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.w600,
                                        color: Color(0xFF047857),
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          );
                        }
                        return const SizedBox.shrink();
                      },
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: mrpCtrl,
                            keyboardType: const TextInputType.numberWithOptions(
                              decimal: true,
                            ),
                            decoration: const InputDecoration(
                              labelText: 'MRP (₹) *',
                              hintText: '50.00',
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextField(
                            controller: spCtrl,
                            keyboardType: const TextInputType.numberWithOptions(
                              decimal: true,
                            ),
                            decoration: const InputDecoration(
                              labelText: 'Selling Price (₹) *',
                              hintText: '45.00',
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: barcodeCtrl,
                      decoration: InputDecoration(
                        labelText: 'Barcode / SKU',
                        hintText: 'e.g. 890123456789',
                        suffixIcon: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (barcodeCtrl.text.isNotEmpty)
                              IconButton(
                                icon: const Icon(
                                  Icons.flash_on_rounded,
                                  color: Colors.orange,
                                  size: 20,
                                ),
                                tooltip: 'Auto-fill details from barcode',
                                onPressed: () async {
                                  final auto =
                                      await BarcodeMedicineService.lookup(
                                        barcodeCtrl.text.trim(),
                                      );
                                  applyAutoFill(auto);
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(
                                        content: Text(
                                          '✓ Auto-filled: ${auto.name}',
                                        ),
                                        backgroundColor: const Color(
                                          0xFF059669,
                                        ),
                                      ),
                                    );
                                  }
                                },
                              ),
                            IconButton(
                              icon: const Icon(
                                Icons.qr_code_scanner_rounded,
                                color: AppColors.primary,
                              ),
                              tooltip: 'Scan Barcode with Camera',
                              onPressed: () async {
                                final code =
                                    await CameraBarcodeScannerScreen.scanCode(
                                      context,
                                    );
                                if (code != null && code.trim().isNotEmpty) {
                                  final clean = code.trim();
                                  final auto =
                                      await BarcodeMedicineService.lookup(
                                        clean,
                                      );
                                  applyAutoFill(auto);
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(
                                        content: Text(
                                          '✓ Auto-filled: ${auto.name} from Barcode!',
                                        ),
                                        backgroundColor: const Color(
                                          0xFF059669,
                                        ),
                                      ),
                                    );
                                  }
                                }
                              },
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'GST Rate',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: AppColors.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Row(
                      children: [0.0, 5.0, 12.0, 18.0].map((rate) {
                        final isSelected = selectedGstRate == rate;
                        return Expanded(
                          child: Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: InkWell(
                              onTap: () =>
                                  setSheetState(() => selectedGstRate = rate),
                              borderRadius: BorderRadius.circular(8),
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  vertical: 10,
                                ),
                                decoration: BoxDecoration(
                                  color: isSelected
                                      ? AppColors.primary
                                      : AppColors.primary.withValues(
                                          alpha: 0.08,
                                        ),
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(
                                    color: isSelected
                                        ? AppColors.primary
                                        : AppColors.primary.withValues(
                                            alpha: 0.2,
                                          ),
                                  ),
                                ),
                                alignment: Alignment.center,
                                child: Text(
                                  '${rate.toInt()}%',
                                  style: TextStyle(
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.bold,
                                    color: isSelected
                                        ? Colors.white
                                        : AppColors.primary,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        );
                      }).toList(),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: hsnCtrl,
                      decoration: const InputDecoration(
                        labelText: 'HSN Code',
                        hintText: 'e.g. 30049099',
                      ),
                    ),
                    const SizedBox(height: 18),
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton(
                        onPressed: () async {
                          final scaffoldMessenger = ScaffoldMessenger.of(
                            context,
                          );
                          final inv = context.read<InventoryProvider>();

                          if (nameCtrl.text.trim().isEmpty &&
                              barcodeCtrl.text.trim().isNotEmpty) {
                            final auto = await BarcodeMedicineService.lookup(
                              barcodeCtrl.text.trim(),
                            );
                            applyAutoFill(auto);
                          }

                          if (nameCtrl.text.trim().isEmpty) {
                            scaffoldMessenger.showSnackBar(
                              const SnackBar(
                                content: Text(
                                  'Please enter medicine name or scan barcode',
                                ),
                              ),
                            );
                            return;
                          }

                          final parsedMrp = double.tryParse(
                            mrpCtrl.text.trim(),
                          );
                          final parsedSp = double.tryParse(spCtrl.text.trim());
                          if (parsedMrp == null || parsedMrp <= 0) {
                            scaffoldMessenger.showSnackBar(
                              const SnackBar(
                                content: Text('Please enter a valid MRP (₹)'),
                              ),
                            );
                            return;
                          }

                          final mrp = parsedMrp;
                          final sp = (parsedSp != null && parsedSp > 0)
                              ? parsedSp
                              : mrp;
                          final billedStock =
                              int.tryParse(stockCtrl.text) ?? 10;
                          final freeStock =
                              int.tryParse(freeSchemeCtrl.text) ?? 0;
                          final totalStock = billedStock + freeStock;
                          final pRate = double.tryParse(purchasePriceCtrl.text);
                          final effectivePrice =
                              (pRate != null && totalStock > 0)
                              ? ((pRate * billedStock) / totalStock)
                              : pRate;

                          final savedName = nameCtrl.text.trim();
                          final savedGeneric = genericCtrl.text.trim();
                          final savedCategory = categoryCtrl.text.trim();
                          final savedStrength = strengthCtrl.text.trim();
                          final savedMfg = mfgCtrl.text.trim();
                          final savedBarcode = barcodeCtrl.text.trim();
                          final savedBatch = batchCtrl.text.trim();
                          final savedMfgDate = mfgDateCtrl.text.trim();
                          final savedExpiry = expiryCtrl.text.trim();
                          final savedHsn = hsnCtrl.text.trim();
                          if (ctx.mounted) Navigator.pop(ctx);
                          final ok = await inv.addMedicine(
                            name: savedName,
                            genericName: savedGeneric.isNotEmpty
                                ? savedGeneric
                                : null,
                            category: savedCategory.isNotEmpty
                                ? savedCategory
                                : 'General',
                            strength: savedStrength.isNotEmpty
                                ? savedStrength
                                : null,
                            manufacturer: savedMfg.isNotEmpty ? savedMfg : null,
                            mrp: mrp,
                            sellingPrice: sp,
                            purchasePrice: effectivePrice,
                            stock: totalStock,
                            barcode: savedBarcode.isNotEmpty
                                ? savedBarcode
                                : null,
                            batchNumber: savedBatch.isNotEmpty
                                ? savedBatch
                                : null,
                            mfgDate: savedMfgDate.isNotEmpty
                                ? savedMfgDate
                                : null,
                            expiryDate: savedExpiry.isNotEmpty
                                ? savedExpiry
                                : '12/2028',
                            gstRate: selectedGstRate,
                            hsnCode: savedHsn.isNotEmpty ? savedHsn : null,
                          );
                          if (context.mounted) {
                            final schemeBadge = freeStock > 0
                                ? ' ($billedStock + $freeStock Free = $totalStock units)'
                                : '';
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Text(
                                  ok
                                      ? '✓ Added $savedName$schemeBadge to inventory!'
                                      : (inv.errorMessage ??
                                            'Failed to add medicine. Please try again.'),
                                ),
                                backgroundColor: ok
                                    ? const Color(0xFF059669)
                                    : Colors.red,
                              ),
                            );
                          }
                        },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.primary,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 14),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                        child: const Text(
                          'Save to Inventory',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    ).whenComplete(() {
      nameCtrl.dispose();
      genericCtrl.dispose();
      strengthCtrl.dispose();
      mfgCtrl.dispose();
      categoryCtrl.dispose();
      mrpCtrl.dispose();
      spCtrl.dispose();
      stockCtrl.dispose();
      freeSchemeCtrl.dispose();
      purchasePriceCtrl.dispose();
      barcodeCtrl.dispose();
      batchCtrl.dispose();
      mfgDateCtrl.dispose();
      expiryCtrl.dispose();
      hsnCtrl.dispose();
    });
  }

  void _showNearExpirySheet(BuildContext context, InventoryProvider inventory) {
    final wholesalerPhoneCtrl = TextEditingController();
    final wholesalerNameCtrl = TextEditingController();

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) {
        int filterDays = 90;
        final currency = NumberFormat.currency(
          locale: 'en_IN',
          symbol: '₹',
          decimalDigits: 2,
        );

        return StatefulBuilder(
          builder: (modalCtx, setModalState) {
            final list = inventory.getExpiringMedicines(days: filterDays);
            final totalUnits = list.fold<int>(0, (sum, m) => sum + m.stock);
            final totalValue = list.fold<double>(
              0.0,
              (sum, m) => sum + (m.stock * m.sellingPrice * 0.75),
            );

            return Container(
              decoration: const BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
              ),
              padding: EdgeInsets.fromLTRB(
                20,
                16,
                20,
                MediaQuery.of(modalCtx).viewInsets.bottom + 20,
              ),
              constraints: BoxConstraints(
                maxHeight: MediaQuery.of(modalCtx).size.height * 0.88,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      decoration: BoxDecoration(
                        color: Colors.grey.shade300,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEF2F2),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFFFECACA)),
                        ),
                        child: const Icon(
                          Icons.event_busy_rounded,
                          color: Color(0xFFDC2626),
                          size: 22,
                        ),
                      ),
                      const SizedBox(width: 12),
                      const Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Near-Expiry Return Alert',
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.bold,
                                color: AppColors.textPrimary,
                              ),
                            ),
                            Text(
                              'Return to Distributor for 100% Credit Note',
                              style: TextStyle(
                                fontSize: 12,
                                color: Color(0xFFDC2626),
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),

                  // Filter days pills (30d, 60d, 90d)
                  Row(
                    children: [
                      for (final d in [30, 60, 90]) ...[
                        Expanded(
                          child: InkWell(
                            onTap: () => setModalState(() => filterDays = d),
                            borderRadius: BorderRadius.circular(8),
                            child: Container(
                              padding: const EdgeInsets.symmetric(vertical: 7),
                              decoration: BoxDecoration(
                                color: filterDays == d
                                    ? const Color(0xFFDC2626)
                                    : const Color(0xFFF1F5F9),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Center(
                                child: Text(
                                  '<$d Days',
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.bold,
                                    color: filterDays == d
                                        ? Colors.white
                                        : AppColors.textSecondary,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                        if (d != 90) const SizedBox(width: 8),
                      ],
                    ],
                  ),
                  const SizedBox(height: 12),

                  // Summary bar
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFFBEB),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: const Color(0xFFFDE68A)),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            '${list.length} Products ($totalUnits units)',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF92400E),
                            ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Flexible(
                          child: Text(
                            'Est. Value: ${currency.format(totalValue)}',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF92400E),
                            ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),

                  // Medicine list
                  if (list.isEmpty) ...[
                    const Expanded(
                      child: Center(
                        child: Text(
                          '✓ Great job! No medicines expiring in this period.',
                          style: TextStyle(
                            color: Color(0xFF059669),
                            fontWeight: FontWeight.bold,
                            fontSize: 13,
                          ),
                        ),
                      ),
                    ),
                  ] else ...[
                    Expanded(
                      child: ListView.separated(
                        itemCount: list.length,
                        separatorBuilder: (_, _) =>
                            const Divider(height: 1, color: Color(0xFFF1F5F9)),
                        itemBuilder: (c, i) {
                          final med = list[i];
                          final days = InventoryProvider.getDaysUntilExpiry(
                            med.expiryDate,
                          );
                          final isExpired = days != null && days < 0;

                          return Padding(
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        children: [
                                          Flexible(
                                            child: Text(
                                              med.name,
                                              style: const TextStyle(
                                                fontWeight: FontWeight.bold,
                                                fontSize: 13.5,
                                              ),
                                            ),
                                          ),
                                          if (med.strength != null &&
                                              med.strength!.isNotEmpty) ...[
                                            const SizedBox(width: 5),
                                            Container(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                    horizontal: 4,
                                                    vertical: 1,
                                                  ),
                                              decoration: BoxDecoration(
                                                color: const Color(0xFFEFF6FF),
                                                borderRadius:
                                                    BorderRadius.circular(4),
                                                border: Border.all(
                                                  color: const Color(
                                                    0xFF93C5FD,
                                                  ),
                                                ),
                                              ),
                                              child: Text(
                                                med.strength!,
                                                style: const TextStyle(
                                                  fontSize: 9,
                                                  fontWeight: FontWeight.bold,
                                                  color: Color(0xFF1D4ED8),
                                                ),
                                              ),
                                            ),
                                          ],
                                        ],
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        'Batch: ${med.batchNumber ?? "-"} • Exp: ${med.expiryDate ?? "-"}',
                                        style: const TextStyle(
                                          fontSize: 11,
                                          color: AppColors.textSecondary,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                Column(
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 6,
                                        vertical: 2,
                                      ),
                                      decoration: BoxDecoration(
                                        color: isExpired
                                            ? const Color(0xFFFEF2F2)
                                            : const Color(0xFFFFFBEB),
                                        borderRadius: BorderRadius.circular(6),
                                        border: Border.all(
                                          color: isExpired
                                              ? const Color(0xFFF87171)
                                              : const Color(0xFFFCD34D),
                                        ),
                                      ),
                                      child: Text(
                                        isExpired ? 'Expired' : '${days}d left',
                                        style: TextStyle(
                                          fontSize: 10,
                                          fontWeight: FontWeight.bold,
                                          color: isExpired
                                              ? const Color(0xFFDC2626)
                                              : const Color(0xFFB45309),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      '${med.stock} in store',
                                      style: const TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.bold,
                                        color: AppColors.textPrimary,
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          );
                        },
                      ),
                    ),
                  ],

                  const SizedBox(height: 10),
                  WholesalerRecipientBar(
                    phoneController: wholesalerPhoneCtrl,
                    nameController: wholesalerNameCtrl,
                  ),
                  const SizedBox(height: 10),
                  Builder(
                    builder: (_) {
                      String buildReturnText() {
                        final buffer = StringBuffer();
                        buffer.writeln(
                          '📋 *EXPIRED / NEAR-EXPIRY MEDICINE RETURN LIST*',
                        );
                        if (wholesalerNameCtrl.text.trim().isNotEmpty) {
                          buffer.writeln(
                            '🏢 Wholesaler: ${wholesalerNameCtrl.text.trim()}',
                          );
                        }
                        buffer.writeln(
                          '🏪 Store: ${context.read<AuthProvider>().pharmacyName}',
                        );
                        buffer.writeln(
                          '📅 Date: ${DateFormat("dd/MM/yyyy").format(DateTime.now())}',
                        );
                        buffer.writeln(
                          '⚠️ Filter: Expiring within $filterDays days',
                        );
                        buffer.writeln(
                          '------------------------------------',
                        );
                        for (int i = 0; i < list.length; i++) {
                          final m = list[i];
                          final d = InventoryProvider.getDaysUntilExpiry(
                            m.expiryDate,
                          );
                          final expInfo = (d != null && d < 0)
                              ? 'EXPIRED'
                              : '${d ?? "-"}d left';
                          buffer.writeln(
                            '${i + 1}. ${m.name} [B: ${m.batchNumber ?? "-"}] - Qty: ${m.stock} (Exp: ${m.expiryDate ?? "-"}, $expInfo)',
                          );
                        }
                        buffer.writeln(
                          '------------------------------------',
                        );
                        buffer.writeln(
                          'Total Items: $totalUnits Units (${list.length} Products)',
                        );
                        buffer.writeln(
                          'Estimated Value: ${currency.format(totalValue)}',
                        );
                        buffer.writeln(
                          'Please arrange pickup and send Credit Note. Thank you!',
                        );
                        return buffer.toString();
                      }

                      return Row(
                        children: [
                          OutlinedButton(
                            onPressed: list.isEmpty
                                ? null
                                : () {
                                    Clipboard.setData(
                                      ClipboardData(text: buildReturnText()),
                                    );
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text('Return list copied!'),
                                        backgroundColor: Color(0xFF059669),
                                      ),
                                    );
                                  },
                            style: OutlinedButton.styleFrom(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 14,
                              ),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                            ),
                            child: const Icon(Icons.copy_rounded, size: 18),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: ElevatedButton.icon(
                              onPressed: list.isEmpty
                                  ? null
                                  : () async {
                                      final text = buildReturnText();
                                      final phone = wholesalerPhoneCtrl.text.trim();
                                      Navigator.pop(modalCtx);
                                      await WhatsAppShareService.launchWhatsApp(
                                        context,
                                        phone: phone,
                                        message: text,
                                      );
                                    },
                              icon: const Icon(Icons.send_rounded, size: 18),
                              label: const Text(
                                'Send Return List on WhatsApp',
                                style: TextStyle(fontWeight: FontWeight.bold),
                              ),
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF059669),
                                foregroundColor: Colors.white,
                                padding: const EdgeInsets.symmetric(vertical: 14),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                            ),
                          ),
                        ],
                      );
                    },
                  ),
                ],
              ),
            );
          },
        );
      },
    ).whenComplete(() {
      wholesalerPhoneCtrl.dispose();
      wholesalerNameCtrl.dispose();
    });
  }

  // Shortage Book (કમી-બુક) / Auto Reorder Sheet
  void _showShortageBookSheet(
    BuildContext context,
    InventoryProvider inventory,
  ) {
    final currency = NumberFormat.currency(
      locale: 'en_IN',
      symbol: '₹',
      decimalDigits: 2,
    );
    final wholesalerPhoneCtrl = TextEditingController();
    final wholesalerNameCtrl = TextEditingController();

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (modalCtx) {
        String filterType = 'ALL'; // ALL, OUT_OF_STOCK, CRITICAL
        final Map<String, int> customQuantities = {};
        final Set<String> excludedIds = {};
        final searchCtrl = TextEditingController();

        return StatefulBuilder(
          builder: (sheetContext, setModalState) {
            // Get all shortage medicines (stock <= minStockAlert)
            final allShortage = inventory.allMedicines
                .where((m) => m.isLowStock)
                .toList();
            allShortage.sort(
              (a, b) => a.stock.compareTo(b.stock),
            ); // 0 stock first

            final filtered = allShortage.where((m) {
              if (filterType == 'OUT_OF_STOCK' && m.stock > 0) return false;
              if (filterType == 'CRITICAL' && m.stock > 5) return false;
              if (searchCtrl.text.trim().isNotEmpty) {
                final q = searchCtrl.text.trim().toLowerCase();
                final matchName = m.name.toLowerCase().contains(q);
                final matchGen =
                    m.genericName?.toLowerCase().contains(q) ?? false;
                final matchMfg =
                    m.manufacturer?.toLowerCase().contains(q) ?? false;
                if (!matchName && !matchGen && !matchMfg) return false;
              }
              return true;
            }).toList();

            final selectedItems = filtered
                .where((m) => !excludedIds.contains(m.id))
                .toList();
            int totalOrderUnits = 0;
            double totalOrderValue = 0;

            for (final m in selectedItems) {
              final defaultQty = math.max(10, (m.minStockAlert * 2) - m.stock);
              final qty = customQuantities[m.id] ?? defaultQty;
              totalOrderUnits += qty;
              final estCost = m.sellingPrice > 0
                  ? (m.sellingPrice * 0.75)
                  : (m.mrp * 0.7);
              totalOrderValue += (estCost * qty);
            }

            final outCount = allShortage.where((m) => m.isOutOfStock).length;
            final critCount = allShortage
                .where((m) => m.stock > 0 && m.stock <= 5)
                .length;

            return Container(
              height: MediaQuery.of(sheetContext).size.height * 0.88,
              padding: EdgeInsets.fromLTRB(
                16,
                12,
                16,
                MediaQuery.of(sheetContext).viewInsets.bottom + 16,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 44,
                      height: 4,
                      decoration: BoxDecoration(
                        color: Colors.grey.shade300,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),

                  // Header
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEF3C7),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: const Icon(
                          Icons.menu_book_rounded,
                          color: Color(0xFFD97706),
                          size: 22,
                        ),
                      ),
                      const SizedBox(width: 10),
                      const Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Shortage Book (કમી-બુક)',
                              style: TextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.bold,
                                color: AppColors.textPrimary,
                              ),
                            ),
                            Text(
                              'Auto Reorder & WhatsApp Order to Wholesalers',
                              style: TextStyle(
                                fontSize: 11.5,
                                color: AppColors.textSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                      IconButton(
                        icon: const Icon(Icons.close_rounded),
                        onPressed: () => Navigator.pop(modalCtx),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),

                  // Search box inside shortage sheet
                  Container(
                    height: 40,
                    decoration: BoxDecoration(
                      color: const Color(0xFFF1F5F9),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: TextField(
                      controller: searchCtrl,
                      onChanged: (_) => setModalState(() {}),
                      style: const TextStyle(fontSize: 13),
                      decoration: const InputDecoration(
                        hintText: 'Search shortage medicine...',
                        hintStyle: TextStyle(
                          fontSize: 12,
                          color: AppColors.textMuted,
                        ),
                        prefixIcon: Icon(
                          Icons.search_rounded,
                          size: 18,
                          color: AppColors.textMuted,
                        ),
                        border: InputBorder.none,
                        contentPadding: EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 10,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),

                  // Filter Chips
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        _buildShortageFilterChip(
                          'ALL',
                          'All Shortage (${allShortage.length})',
                          filterType,
                          (v) {
                            setModalState(() => filterType = v);
                          },
                        ),
                        const SizedBox(width: 6),
                        _buildShortageFilterChip(
                          'OUT_OF_STOCK',
                          'Out of Stock ($outCount)',
                          filterType,
                          (v) {
                            setModalState(() => filterType = v);
                          },
                        ),
                        const SizedBox(width: 6),
                        _buildShortageFilterChip(
                          'CRITICAL',
                          'Critical <=5 ($critCount)',
                          filterType,
                          (v) {
                            setModalState(() => filterType = v);
                          },
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),

                  // Summary Strip
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFFBEB),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: const Color(0xFFFDE68A)),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            '${selectedItems.length} Items ($totalOrderUnits units)',
                            style: const TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF92400E),
                            ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Flexible(
                          child: Text(
                            'Est: ${currency.format(totalOrderValue)}',
                            style: const TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF92400E),
                            ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),

                  // Shortage Items List
                  if (filtered.isEmpty) ...[
                    const Expanded(
                      child: Center(
                        child: Text(
                          '✓ Stock is sufficient! No shortage items found.',
                          style: TextStyle(
                            color: Color(0xFF059669),
                            fontWeight: FontWeight.bold,
                            fontSize: 13,
                          ),
                        ),
                      ),
                    ),
                  ] else ...[
                    Expanded(
                      child: ListView.separated(
                        itemCount: filtered.length,
                        separatorBuilder: (_, _) =>
                            const Divider(height: 1, color: Color(0xFFF1F5F9)),
                        itemBuilder: (ctx, i) {
                          final med = filtered[i];
                          final isExcluded = excludedIds.contains(med.id);
                          final defaultQty = math.max(
                            10,
                            (med.minStockAlert * 2) - med.stock,
                          );
                          final orderQty =
                              customQuantities[med.id] ?? defaultQty;

                          return Container(
                            color: isExcluded
                                ? const Color(0xFFF8FAFC)
                                : Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            child: Row(
                              children: [
                                Checkbox(
                                  value: !isExcluded,
                                  activeColor: const Color(0xFFD97706),
                                  onChanged: (val) {
                                    setModalState(() {
                                      if (val == true) {
                                        excludedIds.remove(med.id);
                                      } else {
                                        excludedIds.add(med.id);
                                      }
                                    });
                                  },
                                ),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        children: [
                                          Flexible(
                                            child: Text(
                                              med.name,
                                              style: TextStyle(
                                                fontWeight: FontWeight.bold,
                                                fontSize: 13.5,
                                                decoration: isExcluded
                                                    ? TextDecoration.lineThrough
                                                    : null,
                                                color: isExcluded
                                                    ? AppColors.textMuted
                                                    : AppColors.textPrimary,
                                              ),
                                            ),
                                          ),
                                          if (med.strength != null &&
                                              med.strength!.isNotEmpty) ...[
                                            const SizedBox(width: 4),
                                            Container(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                    horizontal: 4,
                                                    vertical: 1,
                                                  ),
                                              decoration: BoxDecoration(
                                                color: const Color(0xFFEFF6FF),
                                                borderRadius:
                                                    BorderRadius.circular(4),
                                                border: Border.all(
                                                  color: const Color(
                                                    0xFF93C5FD,
                                                  ),
                                                ),
                                              ),
                                              child: Text(
                                                med.strength!,
                                                style: const TextStyle(
                                                  fontSize: 9,
                                                  fontWeight: FontWeight.bold,
                                                  color: Color(0xFF1D4ED8),
                                                ),
                                              ),
                                            ),
                                          ],
                                        ],
                                      ),
                                      const SizedBox(height: 2),
                                      Row(
                                        children: [
                                          Container(
                                            padding: const EdgeInsets.symmetric(
                                              horizontal: 5,
                                              vertical: 1,
                                            ),
                                            decoration: BoxDecoration(
                                              color: med.stock <= 0
                                                  ? const Color(0xFFFEF2F2)
                                                  : const Color(0xFFFFFBEB),
                                              borderRadius:
                                                  BorderRadius.circular(4),
                                            ),
                                            child: Text(
                                              med.stock <= 0
                                                  ? 'Out of Stock (0)'
                                                  : 'Current: ${med.stock}',
                                              style: TextStyle(
                                                fontSize: 10,
                                                fontWeight: FontWeight.bold,
                                                color: med.stock <= 0
                                                    ? AppColors.error
                                                    : const Color(0xFFB45309),
                                              ),
                                            ),
                                          ),
                                          if (med.manufacturer != null &&
                                              med.manufacturer!.isNotEmpty) ...[
                                            const SizedBox(width: 6),
                                            Flexible(
                                              child: Text(
                                                med.manufacturer!,
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(
                                                  fontSize: 10.5,
                                                  color: AppColors.textMuted,
                                                ),
                                              ),
                                            ),
                                          ],
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                                // Order Qty Stepper
                                Container(
                                  decoration: BoxDecoration(
                                    color: const Color(0xFFF1F5F9),
                                    borderRadius: BorderRadius.circular(8),
                                    border: Border.all(
                                      color: const Color(0xFFE2E8F0),
                                    ),
                                  ),
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      InkWell(
                                        onTap: isExcluded || orderQty <= 1
                                            ? null
                                            : () {
                                                setModalState(() {
                                                  customQuantities[med.id] =
                                                      orderQty - 5 > 0
                                                      ? orderQty - 5
                                                      : 1;
                                                });
                                              },
                                        child: const Padding(
                                          padding: EdgeInsets.symmetric(
                                            horizontal: 7,
                                            vertical: 4,
                                          ),
                                          child: Icon(
                                            Icons.remove_rounded,
                                            size: 14,
                                            color: AppColors.textSecondary,
                                          ),
                                        ),
                                      ),
                                      Padding(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 4,
                                        ),
                                        child: Text(
                                          '$orderQty',
                                          style: const TextStyle(
                                            fontWeight: FontWeight.bold,
                                            fontSize: 13,
                                          ),
                                        ),
                                      ),
                                      InkWell(
                                        onTap: isExcluded
                                            ? null
                                            : () {
                                                setModalState(() {
                                                  customQuantities[med.id] =
                                                      orderQty + 5;
                                                });
                                              },
                                        child: const Padding(
                                          padding: EdgeInsets.symmetric(
                                            horizontal: 7,
                                            vertical: 4,
                                          ),
                                          child: Icon(
                                            Icons.add_rounded,
                                            size: 14,
                                            color: AppColors.primary,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
                    ),
                  ],

                  const SizedBox(height: 10),
                  WholesalerRecipientBar(
                    phoneController: wholesalerPhoneCtrl,
                    nameController: wholesalerNameCtrl,
                  ),
                  const SizedBox(height: 10),
                  // WhatsApp 1-Click Order Button
                  Builder(
                    builder: (_) {
                      String buildShortageText() {
                        final buffer = StringBuffer();
                        buffer.writeln(
                          '📦 *PURCHASE ORDER (કમી-બુક / SHORTAGE)*',
                        );
                        if (wholesalerNameCtrl.text.trim().isNotEmpty) {
                          buffer.writeln(
                            '🏢 Wholesaler: ${wholesalerNameCtrl.text.trim()}',
                          );
                        }
                        buffer.writeln(
                          '📅 Date: ${DateFormat("dd/MM/yyyy").format(DateTime.now())}',
                        );
                        buffer.writeln(
                          '🏪 Store: ${context.read<AuthProvider>().pharmacyName}',
                        );
                        buffer.writeln(
                          '------------------------------------',
                        );
                        for (int i = 0; i < selectedItems.length; i++) {
                          final m = selectedItems[i];
                          final defaultQty = math.max(
                            10,
                            (m.minStockAlert * 2) - m.stock,
                          );
                          final qty =
                              customQuantities[m.id] ?? defaultQty;
                          final strengthStr =
                              (m.strength != null && m.strength!.isNotEmpty)
                              ? ' [${m.strength}]'
                              : '';
                          buffer.writeln(
                            '${i + 1}. ${m.name}$strengthStr - Order: $qty units (Current Stock: ${m.stock})',
                          );
                        }
                        buffer.writeln(
                          '------------------------------------',
                        );
                        buffer.writeln(
                          'Total Items: ${selectedItems.length} Products',
                        );
                        buffer.writeln(
                          'Total Order Quantity: $totalOrderUnits Units',
                        );
                        buffer.writeln(
                          'Est. Value: ${currency.format(totalOrderValue)}',
                        );
                        buffer.writeln(
                          'Please confirm dispatch & delivery timing. Thank you!',
                        );
                        return buffer.toString();
                      }

                      return Row(
                        children: [
                          OutlinedButton(
                            onPressed: selectedItems.isEmpty
                                ? null
                                : () {
                                    Clipboard.setData(
                                      ClipboardData(text: buildShortageText()),
                                    );
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text('Shortage order copied!'),
                                        backgroundColor: Color(0xFF059669),
                                      ),
                                    );
                                  },
                            style: OutlinedButton.styleFrom(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 14,
                              ),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                            ),
                            child: const Icon(Icons.copy_rounded, size: 18),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: ElevatedButton.icon(
                              onPressed: selectedItems.isEmpty
                                  ? null
                                  : () async {
                                      final orderText = buildShortageText();
                                      final phone = wholesalerPhoneCtrl.text.trim();
                                      Navigator.pop(modalCtx);
                                      await WhatsAppShareService.launchWhatsApp(
                                        context,
                                        phone: phone,
                                        message: orderText,
                                      );
                                    },
                              icon: const Icon(Icons.send_rounded, size: 18),
                              label: const Text(
                                'Send WhatsApp Order to Wholesaler',
                                style: TextStyle(fontWeight: FontWeight.bold),
                              ),
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF059669),
                                foregroundColor: Colors.white,
                                padding: const EdgeInsets.symmetric(vertical: 14),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                            ),
                          ),
                        ],
                      );
                    },
                  ),
                ],
              ),
            );
          },
        );
      },
    ).whenComplete(() {
      wholesalerPhoneCtrl.dispose();
      wholesalerNameCtrl.dispose();
    });
  }

  Widget _buildShortageFilterChip(
    String value,
    String label,
    String activeValue,
    ValueChanged<String> onSelected,
  ) {
    final isSelected = value == activeValue;
    return ChoiceChip(
      label: Text(label),
      selected: isSelected,
      onSelected: (_) => onSelected(value),
      selectedColor: const Color(0xFFFEF3C7),
      backgroundColor: const Color(0xFFF1F5F9),
      labelStyle: TextStyle(
        fontSize: 11,
        fontWeight: FontWeight.bold,
        color: isSelected ? const Color(0xFFB45309) : AppColors.textSecondary,
      ),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(8),
        side: BorderSide(
          color: isSelected ? const Color(0xFFFDE68A) : Colors.transparent,
        ),
      ),
    );
  }

  // Schedule H1 & Narcotic Statutory Register Sheet (FDCA Inspection Ready)
  void _showScheduleH1RegisterSheet(
    BuildContext context,
    InventoryProvider inventory,
  ) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (modalCtx) {
        bool isLoadingH1 = true;
        bool fetchStarted = false;
        List<dynamic> entries = [];
        String searchQ = '';
        final searchCtrl = TextEditingController();

        return StatefulBuilder(
          builder: (sheetCtx, setSheetState) {
            Future<void> fetchEntries() async {
              try {
                final res = await ApiService.get(ApiEndpoints.scheduleH1);
                if (res.success && res.data != null) {
                  final raw = res.data;
                  final list = raw is List
                      ? raw
                      : (raw is Map ? raw['data'] : const []);
                  if (sheetCtx.mounted) {
                    setSheetState(() {
                      entries = (list is List) ? list : [];
                      isLoadingH1 = false;
                    });
                  }
                } else {
                  if (sheetCtx.mounted) {
                    setSheetState(() => isLoadingH1 = false);
                  }
                }
              } catch (e) {
                if (sheetCtx.mounted) setSheetState(() => isLoadingH1 = false);
              }
            }

            if (!fetchStarted) {
              fetchStarted = true;
              fetchEntries();
            }

            final filteredEntries = entries.where((e) {
              if (searchQ.trim().isEmpty) return true;
              final q = searchQ.trim().toLowerCase();
              final pName = (e['patient_name'] ?? '').toString().toLowerCase();
              final dName = (e['doctor_name'] ?? '').toString().toLowerCase();
              final mName = (e['medicine_name'] ?? '').toString().toLowerCase();
              final bNum = (e['batch_number'] ?? '').toString().toLowerCase();
              return pName.contains(q) ||
                  dName.contains(q) ||
                  mName.contains(q) ||
                  bNum.contains(q);
            }).toList();

            return Container(
              height: MediaQuery.of(sheetCtx).size.height * 0.90,
              padding: EdgeInsets.fromLTRB(
                16,
                12,
                16,
                MediaQuery.of(sheetCtx).viewInsets.bottom + 16,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 44,
                      height: 4,
                      decoration: BoxDecoration(
                        color: Colors.grey.shade300,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),

                  // Header
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEF2F2),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: const Icon(
                          Icons.gavel_rounded,
                          color: Color(0xFFDC2626),
                          size: 22,
                        ),
                      ),
                      const SizedBox(width: 10),
                      const Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Schedule H1 Digital Register',
                              style: TextStyle(
                                fontSize: 16.5,
                                fontWeight: FontWeight.bold,
                                color: AppColors.textPrimary,
                              ),
                            ),
                            Text(
                              'FDCA Statutory Compliance (Rule 65 & 97)',
                              style: TextStyle(
                                fontSize: 11,
                                color: AppColors.textSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                      IconButton(
                        icon: const Icon(Icons.close_rounded),
                        onPressed: () => Navigator.pop(modalCtx),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),

                  // Search Box
                  Container(
                    height: 40,
                    decoration: BoxDecoration(
                      color: const Color(0xFFF1F5F9),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: TextField(
                      controller: searchCtrl,
                      onChanged: (val) => setSheetState(() => searchQ = val),
                      style: const TextStyle(fontSize: 13),
                      decoration: const InputDecoration(
                        hintText: 'Search Patient, Doctor, Drug, or Batch...',
                        hintStyle: TextStyle(
                          fontSize: 12,
                          color: AppColors.textMuted,
                        ),
                        prefixIcon: Icon(
                          Icons.search_rounded,
                          size: 18,
                          color: AppColors.textMuted,
                        ),
                        border: InputBorder.none,
                        contentPadding: EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 10,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),

                  // Summary Strip
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFFECFDF5),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: const Color(0xFFA7F3D0)),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            '${filteredEntries.length} Entries Verified',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF065F46),
                            ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(width: 8),
                        const Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.verified_rounded,
                              size: 14,
                              color: Color(0xFF059669),
                            ),
                            SizedBox(width: 4),
                            Text(
                              'Inspector Ready',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.bold,
                                color: Color(0xFF059669),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),

                  // List of Register Entries
                  if (isLoadingH1) ...[
                    const Expanded(
                      child: Center(
                        child: CircularProgressIndicator(
                          color: AppColors.primary,
                        ),
                      ),
                    ),
                  ] else if (filteredEntries.isEmpty) ...[
                    const Expanded(
                      child: Center(
                        child: Text(
                          '✓ No Schedule H1 records found for this period.',
                          style: TextStyle(
                            color: Color(0xFF059669),
                            fontWeight: FontWeight.bold,
                            fontSize: 13,
                          ),
                        ),
                      ),
                    ),
                  ] else ...[
                    Expanded(
                      child: ListView.separated(
                        itemCount: filteredEntries.length,
                        separatorBuilder: (_, _) =>
                            const Divider(height: 1, color: Color(0xFFF1F5F9)),
                        itemBuilder: (ctx, i) {
                          final e = filteredEntries[i];
                          final dateStr = (e['supply_date'] ?? '').toString();
                          final pName = (e['patient_name'] ?? 'Walk-in Patient')
                              .toString();
                          final dName = (e['doctor_name'] ?? 'R.M.P.')
                              .toString();
                          final mName = (e['medicine_name'] ?? '').toString();
                          final bNum = (e['batch_number'] ?? 'DEFAULT')
                              .toString();
                          final qty = e['quantity'] ?? 1;
                          final unit = (e['unit'] ?? 'Strip').toString();
                          final billNo = (e['bill_number'] ?? '').toString();

                          return Padding(
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  mainAxisAlignment:
                                      MainAxisAlignment.spaceBetween,
                                  children: [
                                    Flexible(
                                      child: Text(
                                        mName,
                                        style: const TextStyle(
                                          fontWeight: FontWeight.bold,
                                          fontSize: 14,
                                        ),
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ),
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 7,
                                        vertical: 2,
                                      ),
                                      decoration: BoxDecoration(
                                        color: const Color(0xFFEFF6FF),
                                        borderRadius: BorderRadius.circular(6),
                                        border: Border.all(
                                          color: const Color(0xFFBFDBFE),
                                        ),
                                      ),
                                      child: Text(
                                        '$qty $unit',
                                        style: const TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.bold,
                                          color: Color(0xFF1D4ED8),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 3),
                                Row(
                                  children: [
                                    const Icon(
                                      Icons.person_rounded,
                                      size: 12,
                                      color: AppColors.textMuted,
                                    ),
                                    const SizedBox(width: 4),
                                    Expanded(
                                      child: Text(
                                        'Patient: $pName',
                                        style: const TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w600,
                                          color: AppColors.textPrimary,
                                        ),
                                      ),
                                    ),
                                    Text(
                                      dateStr,
                                      style: const TextStyle(
                                        fontSize: 11,
                                        color: AppColors.textMuted,
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 2),
                                Row(
                                  children: [
                                    const Icon(
                                      Icons.medical_services_rounded,
                                      size: 12,
                                      color: Color(0xFF7C3AED),
                                    ),
                                    const SizedBox(width: 4),
                                    Expanded(
                                      child: Text(
                                        'Prescriber: $dName',
                                        style: const TextStyle(
                                          fontSize: 11.5,
                                          color: Color(0xFF6B21A8),
                                          fontWeight: FontWeight.w500,
                                        ),
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    Flexible(
                                      child: Text(
                                        'Batch: $bNum${billNo.isNotEmpty ? " • $billNo" : ""}',
                                        style: const TextStyle(
                                          fontSize: 10.5,
                                          color: AppColors.textSecondary,
                                          fontFamily: 'monospace',
                                        ),
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          );
                        },
                      ),
                    ),
                  ],

                  const SizedBox(height: 10),
                  // Copy FDCA Inspection Table Button
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      onPressed: filteredEntries.isEmpty
                          ? null
                          : () {
                              final buffer = StringBuffer();
                              buffer.writeln(
                                '⚖️ *SCHEDULE H1 STATUTORY REGISTER (RULE 65 & 97)*',
                              );
                              buffer.writeln(
                                '📅 Date: ${DateFormat("dd/MM/yyyy").format(DateTime.now())}',
                              );
                              buffer.writeln(
                                '🏛️ Authority: Food & Drug Control Administration (FDCA)',
                              );
                              buffer.writeln(
                                '----------------------------------------------------',
                              );
                              for (int i = 0; i < filteredEntries.length; i++) {
                                final e = filteredEntries[i];
                                buffer.writeln(
                                  '${i + 1}. Date: ${e['supply_date']} | Patient: ${e['patient_name']} | Dr: ${e['doctor_name']} | Drug: ${e['medicine_name']} [B: ${e['batch_number']}] | Qty: ${e['quantity']} ${e['unit']} | Bill: ${e['bill_number'] ?? "-"}',
                                );
                              }
                              buffer.writeln(
                                '----------------------------------------------------',
                              );
                              buffer.writeln(
                                'Total Entries: ${filteredEntries.length} Records Verified',
                              );
                              buffer.writeln(
                                'Sign of Registered Pharmacist: [ Certified ]',
                              );

                              Clipboard.setData(
                                ClipboardData(text: buffer.toString()),
                              );
                              Navigator.pop(modalCtx);
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Row(
                                    children: [
                                      Icon(
                                        Icons.check_circle_rounded,
                                        color: Colors.white,
                                        size: 18,
                                      ),
                                      SizedBox(width: 8),
                                      Expanded(
                                        child: Text(
                                          '✓ Schedule H1 Inspection Register copied to clipboard!',
                                        ),
                                      ),
                                    ],
                                  ),
                                  backgroundColor: Color(0xFF059669),
                                  duration: Duration(seconds: 3),
                                ),
                              );
                            },
                      icon: const Icon(Icons.copy_rounded, size: 18),
                      label: const Text(
                        'Copy FDCA Inspection Register',
                        style: TextStyle(fontWeight: FontWeight.bold),
                      ),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF0F172A),
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }
}

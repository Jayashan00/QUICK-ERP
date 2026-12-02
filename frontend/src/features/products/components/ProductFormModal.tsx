import { useEffect, useRef, useState } from 'react';
import { TENANT_PERMISSIONS as PERMISSIONS } from '@/core/permissions';
import { usePermission } from '@/core/permissions/permission-context';
import { Button } from '@/shared/components/common/Button';
import { Modal } from '@/shared/components/common/Modal';
import { ErrorState } from '@/shared/components/feedback/ErrorState';
import { LoadingSpinner } from '@/shared/components/feedback/LoadingSpinner';
import { getErrorMessage } from '@/shared/validation';
import { appToast } from '@/shared/utils/toast';
import { useStockWorkflowMutations, type OpeningStockFormValues } from '@/features/inventory';

import { ProductForm } from './ProductForm';
import { useProduct } from '../hooks/useProduct';
import { useProductDocuments } from '../hooks/useProductDocuments';
import { useProductImages } from '../hooks/useProductImages';
import { useProductSpecifications } from '../hooks/useProductSpecifications';
import { useProductMutations } from '../hooks/useProducts';
import type { ProductFormValues } from '../schemas/productSchema';

interface ProductFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  productId?: string | null;
}

const FORM_ID = 'product-modal-form';

export function ProductFormModal({ isOpen, onClose, productId }: ProductFormModalProps) {
  const isEditing = Boolean(productId);
  const [temporaryProductId] = useState(() => `draft-product-${crypto.randomUUID().slice(0, 8)}`);
  const resourceProductId = productId ?? temporaryProductId;

  const detail = useProduct(isOpen && productId ? productId : undefined);
  const productImages = useProductImages(resourceProductId);
  const { attachToProduct, discardTemporary } = productImages;
  const productDocuments = useProductDocuments(resourceProductId);
  const {
    attachToProduct: attachDocumentsToProduct,
    discardTemporary: discardTemporaryDocuments,
  } = productDocuments;
  const productSpecifications = useProductSpecifications(resourceProductId);
  const {
    attachToProduct: attachSpecificationsToProduct,
    discardTemporary: discardTemporarySpecifications,
  } = productSpecifications;

  const mutations = useProductMutations();
  const stockMutations = useStockWorkflowMutations();

  const canManageImages = usePermission(
    isEditing ? PERMISSIONS.PRODUCTS.PRODUCTS_EDIT : PERMISSIONS.PRODUCTS.PRODUCTS_CREATE,
  );
  const canDownloadDocuments = usePermission(PERMISSIONS.PRODUCTS.PRODUCTS_DOWNLOAD);
  const canManagePrices = usePermission(PERMISSIONS.PRODUCTS.PRODUCTS_MANAGE_PRICES);
  const canManageLifecycle = usePermission(PERMISSIONS.PRODUCTS.PRODUCTS_ACTIVATE);
  const canAdjustStock = usePermission(PERMISSIONS.INVENTORY.STOCK_ADJUST);
  const canApproveStock = usePermission(PERMISSIONS.INVENTORY.STOCK_APPROVE);
  const canRecordOpeningStock = canAdjustStock && canApproveStock;

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isFormBusy, setIsFormBusy] = useState(false);
  const draftResourcesFinalized = useRef(isEditing);

  useEffect(() => {
    if (isOpen) {
      setSubmitError(null);
      draftResourcesFinalized.current = isEditing;
    }
  }, [isEditing, isOpen]);

  const cleanupTemporaryDrafts = () => {
    if (!isEditing && !draftResourcesFinalized.current) {
      discardTemporary();
      discardTemporaryDocuments();
      discardTemporarySpecifications();
      draftResourcesFinalized.current = true;
    }
  };

  const handleClose = () => {
    if (isFormBusy || mutations.isSaving) return;
    cleanupTemporaryDrafts();
    onClose();
  };

  const handleSubmit = async (
    values: ProductFormValues,
    openingStock?: OpeningStockFormValues,
  ) => {
    setSubmitError(null);
    try {
      if (productId) {
        await mutations.updateProduct(productId, values);
        appToast.success(
          `${values.type === 'service' ? 'Service' : 'Product'} updated successfully.`,
        );
        onClose();
      } else {
        const created = await mutations.createProduct(values);
        if (openingStock) {
          try {
            await stockMutations.recordOpeningStock(created.id, openingStock);
          } catch (error) {
            await mutations.deleteProduct(created.id).catch(() => undefined);
            throw error;
          }
        }
        await Promise.all([
          attachToProduct(created.id),
          attachDocumentsToProduct(created.id),
          attachSpecificationsToProduct(created.id),
        ]);
        draftResourcesFinalized.current = true;
        appToast.success(
          openingStock
            ? 'Product and opening stock created successfully.'
            : `${values.type === 'service' ? 'Service' : 'Product'} created successfully.`,
        );
        onClose();
      }
    } catch (error) {
      const msg = getErrorMessage(
        error,
        `Unable to save the ${values.type === 'service' ? 'service' : 'product'}. Review the form and try again.`,
      );
      setSubmitError(msg);
      appToast.error(msg);
    }
  };

  const isBusy = isFormBusy || mutations.isSaving;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={
        isEditing
          ? `Edit ${detail.product?.name ?? 'Product or Service'}`
          : 'Add Product or Service'
      }
      maxWidth="880px"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={handleClose} disabled={isBusy}>
            Cancel
          </Button>
          {(!isEditing || detail.product) && (
            <Button
              type="submit"
              form={FORM_ID}
              variant="primary"
              className="bg-gradient-to-r from-[#8b5cf6] to-[#6d28d9] text-white shadow-sm hover:from-[#7c3aed] hover:to-[#5b21b6]"
              isLoading={isBusy}
              disabled={isBusy}
            >
              {isEditing ? 'Save Changes' : 'Create Product'}
            </Button>
          )}
        </div>
      }
    >
      {isEditing && detail.isLoading ? (
        <div className="flex h-48 items-center justify-center">
          <LoadingSpinner />
        </div>
      ) : isEditing && (detail.error || !detail.product) ? (
        <ErrorState
          message={detail.error ?? 'Unable to load product details.'}
          onRetry={() => void detail.refetch()}
        />
      ) : (
        <ProductForm
          variant="modal"
          formId={FORM_ID}
          hideActions
          onBusyChange={setIsFormBusy}
          initialData={isEditing ? (detail.product ?? undefined) : undefined}
          imageProductId={resourceProductId}
          canManageImages={canManageImages}
          documentProductId={resourceProductId}
          canManageDocuments={canManageImages}
          canDownloadDocuments={canDownloadDocuments}
          specificationProductId={resourceProductId}
          canManageSpecifications={canManageImages}
          canManagePrices={canManagePrices}
          canManageLifecycle={canManageLifecycle}
          canRecordOpeningStock={canRecordOpeningStock}
          isSaving={mutations.isSaving}
          submitError={submitError}
          onSubmit={handleSubmit}
          onCancel={handleClose}
        />
      )}
    </Modal>
  );
}

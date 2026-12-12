/**
 * ImageCropModal — backward-compat thin re-export of ImageEditModal.
 *
 * ChatScreen and ContentEditScreen both import `{ ImageCropModal, CroppedImage }`
 * from this file; those imports continue working without any changes at the
 * call-sites. The underlying implementation is now the full ImageEditModal.
 */
export type { EditedImage as CroppedImage } from './ImageEditModal';
export { ImageEditModal as ImageCropModal } from './ImageEditModal';

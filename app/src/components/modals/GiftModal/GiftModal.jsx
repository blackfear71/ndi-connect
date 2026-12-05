import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { Button, Form, Modal } from 'react-bootstrap';
import { FaGift } from 'react-icons/fa6';
import { GiCardboardBox } from 'react-icons/gi';
import { GrMoney } from 'react-icons/gr';
import { IoGiftSharp } from 'react-icons/io5';

import { IncrementInput, TextInput } from '../../../components/inputs';
import { Message, SpinnerButton } from '../../../components/shared';

import { EnumAction } from '../../../enums';

/**
 * Modale cadeau
 */
const GiftModal = ({ gift, formData, modalOptions, setModalOptions, onClose, isSubmitting }) => {
    // Traductions
    const { t } = useTranslation();

    // Local states
    const nameInputRef = useRef(null);

    /**
     * Réinitialise le message à l'ouverture de la modale
     */
    useEffect(() => {
        // Focus à la création
        if (modalOptions?.isOpen) {
            modalOptions.action === EnumAction.CREATE && nameInputRef.current?.focus();
        }
    }, [modalOptions?.isOpen]);

    /**
     * Définit le message affiché
     * @param {*} message Message à afficher
     */
    const setModalMessage = (message) => {
        setModalOptions((prev) => ({ ...prev, message: message }));
    };

    return (
        <Modal show onHide={onClose} centered backdrop="static">
            <Form onSubmit={formData.handleSubmit}>
                <fieldset disabled={isSubmitting}>
                    <Modal.Header closeButton>
                        <Modal.Title>
                            <FaGift />
                            {modalOptions.action === EnumAction.CREATE ? t('edition.addGift') : t('edition.manageGift')}
                        </Modal.Title>
                    </Modal.Header>

                    <Modal.Body>
                        {/* Statistiques */}
                        {modalOptions.action === EnumAction.UPDATE && (
                            <div className="modal-statistics">
                                {/* Cadeaux restants */}
                                <div className="modal-group-content">
                                    {/* Titre */}
                                    <div className="modal-group-content-title">{t('edition.remainingGifts')}</div>

                                    {/* Valeur */}
                                    <div className={`modal-group-content-value ${gift?.remainingQuantity > 0 ? 'gold' : 'gray'}`}>
                                        {gift?.remainingQuantity ?? 0}
                                    </div>
                                </div>

                                {/* Cadeaux attribués */}
                                <div className="modal-group-content">
                                    {/* Titre */}
                                    <div className="modal-group-content-title">{t('edition.assignedGifts')}</div>

                                    {/* Valeur */}
                                    <div
                                        className={`modal-group-content-value ${gift && gift.quantity - gift.remainingQuantity > 0 ? 'green' : 'gray'}`}
                                    >
                                        {gift ? gift.quantity - gift.remainingQuantity : 0}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Formulaire */}
                        <div className="modal-group">
                            <div className="modal-group-content gap-2">
                                {/* Nom */}
                                <TextInput
                                    title={t('edition.name')}
                                    icon={<IoGiftSharp />}
                                    name="name"
                                    ref={nameInputRef}
                                    placeholder={t('edition.name')}
                                    value={formData.values.name}
                                    onChange={formData.handleChange}
                                    error={formData.submitCount > 0 && formData.errors.name}
                                    maxLength={100}
                                    required={true}
                                />

                                {/* Valeur */}
                                <IncrementInput
                                    title={t('edition.value')}
                                    icon={<GrMoney />}
                                    name="value"
                                    value={formData.values.value}
                                    onChange={(value) => formData.setFieldValue('value', value)}
                                    error={formData.submitCount > 0 && formData.errors.value}
                                    required={true}
                                />

                                {/* Quantité */}
                                <IncrementInput
                                    title={t('edition.quantity')}
                                    icon={<GiCardboardBox />}
                                    name="quantity"
                                    value={formData.values.quantity}
                                    onChange={(value) => formData.setFieldValue('quantity', value)}
                                    error={formData.submitCount > 0 && formData.errors.quantity}
                                    required={true}
                                />
                            </div>
                        </div>
                    </Modal.Body>

                    <Modal.Footer>
                        {/* Message */}
                        {modalOptions.message && (
                            <div className="modal-message">
                                <Message
                                    code={modalOptions.message.code}
                                    params={modalOptions.message.params}
                                    type={modalOptions.message.type}
                                    inline={true}
                                    setMessage={setModalMessage}
                                />
                            </div>
                        )}

                        {/* Boutons d'action */}
                        <div className="gap-2 modal-footer-actions">
                            <Button type="button" variant="outline-text-action" onClick={() => onClose()} disabled={isSubmitting}>
                                {t('common.close')}
                            </Button>

                            <SpinnerButton label={t('common.validate')} isSubmitting={isSubmitting} />
                        </div>
                    </Modal.Footer>
                </fieldset>
            </Form>
        </Modal>
    );
};

export default GiftModal;

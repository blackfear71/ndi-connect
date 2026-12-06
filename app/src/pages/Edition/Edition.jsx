import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import { useFormik } from 'formik';
import * as Yup from 'yup';

import { combineLatest, forkJoin, of, switchMap } from 'rxjs';
import { catchError, finalize, map, take } from 'rxjs/operators';

import { Button, Image, Spinner, Tab, Tabs } from 'react-bootstrap';
import { FaComputer, FaStar } from 'react-icons/fa6';
import { LuQrCode } from 'react-icons/lu';

import { EditionAbout, EditionGifts, EditionPlayers } from '../../components/features';
import { ConfirmModal, EditionModal, GiftModal, PlayerModal, QrCodeModal, RewardModal } from '../../components/modals';
import { Message } from '../../components/shared';

import { useAuth } from '../../utils/context/AuthContext';
import { useSse } from '../../utils/context/SseContext';
import { getCardUrl } from '../../utils/helpers/cardHelper';
import { getDayFromDate, getLocalizedTime } from '../../utils/helpers/dateHelper';

import { EnumAction } from '../../enums';

import { CardsService, EditionsService, GiftsService, PlayersService, RewardsService } from '../../api';

import './Edition.css';

// Valeurs initiales des formulaires
const initialEditionValues = {
    location: '',
    startDate: '',
    startTime: '',
    endTime: '',
    picture: null,
    pictureAction: null,
    theme: '',
    description: '',
    challenge: ''
};
const initialGiftValues = {
    id: null,
    name: '',
    value: 0,
    quantity: 0
};
const initialPlayerValues = {
    id: null,
    name: '',
    points: 0,
    giveaway: 0,
    giveawayPlayerId: '',
    cardPlayerId: ''
};
const initialRewardValues = {
    giftId: '',
    playerId: null
};

/**
 * Page détail édition
 */
const Edition = () => {
    // Router
    const { id } = useParams();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();

    // Contexte
    const { authMessage, setAuthMessage, rights } = useAuth();
    const { events } = useSse();

    // Traductions
    const { t } = useTranslation();

    // Local states
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState(null);
    const [scannedCode, setScannedCode] = useState(null);
    const [modalOptionsConfirm, setModalOptionsConfirm] = useState({
        content: '',
        action: null,
        data: null,
        isOpen: false,
        message: null
    });
    const [modalOptionsEdition, setModalOptionsEdition] = useState({
        action: null,
        isOpen: false,
        message: null
    });
    const [modalOptionsGift, setModalOptionsGift] = useState({
        action: null,
        giftId: null,
        isOpen: false,
        message: null
    });
    const [modalOptionsPlayer, setModalOptionsPlayer] = useState({
        action: null,
        playerId: null,
        cardCode: null,
        isOpen: false,
        message: null
    });
    const [modalOptionsQrCode, setModalOptionsQrCode] = useState({
        url: null,
        action: null,
        text1: null,
        text2: null,
        badge: null,
        isOpen: false
    });
    const [modalOptionsReward, setModalOptionsReward] = useState({
        playerId: null,
        isOpen: false,
        message: null
    });

    // API states
    const [edition, setEdition] = useState();
    const [gifts, setGifts] = useState([]);
    const [players, setPlayers] = useState([]);

    // Constantes
    const editionUrl = `${import.meta.env.VITE_APP_URL}/edition/${id}`;
    const canManageEdition = rights.isSuperAdmin || (rights.isAdmin && new Date() <= new Date(edition?.endDate));

    /**
     * Schéma de validation Yup de l'édition
     */
    const editionValidationSchema = useMemo(() => {
        return Yup.object({
            startDate: Yup.string().required('errors.invalidStartDate'),
            startTime: Yup.string().required('errors.invalidStartTime'),
            endTime: Yup.string().required('errors.invalidEndTime'),
            location: Yup.string().required('errors.invalidLocation'),
            picture: Yup.mixed()
                .nullable()
                .test('file-type', 'errors.invalidFileType', (value) => {
                    if (!value || typeof value === 'string') {
                        return true;
                    }

                    return ['image/jpeg', 'image/png', 'image/webp'].includes(value.type);
                })
        });
    }, []);

    /**
     * Schéma de validation Yup des cadeaux
     */
    const giftValidationSchema = useMemo(() => {
        const currentGift = gifts.find((g) => g.id === modalOptionsGift.giftId);

        return Yup.object({
            name: Yup.string().required('errors.invalidName'),
            value: Yup.number()
                .typeError('errors.invalidValue')
                .required('errors.invalidValue')
                .integer('errors.invalidValue')
                .positive('errors.invalidValue'),
            quantity: Yup.number()
                .typeError('errors.invalidQuantity')
                .required('errors.invalidQuantity')
                .min(0, 'errors.invalidQuantity')
                .test('gift-reward-count', 'errors.quantityAttribution', (value) => !currentGift || value >= currentGift.rewardCount)
        });
    }, [modalOptionsGift.giftId, gifts]);

    /**
     * Schéma de validation Yup des participants
     */
    const playerValidationSchema = useMemo(() => {
        const currentPlayer = players.find((p) => p.id === modalOptionsPlayer.playerId);

        // Indicateur liste de participants proposée pour rattacher un QR code
        const hasCardPlayerChoice = modalOptionsPlayer.action === EnumAction.CREATE && !!modalOptionsPlayer.cardCode && players.length > 0;

        return Yup.object({
            cardPlayerId: Yup.mixed().test(
                'cardPlayerId-choice',
                'errors.invalidCardPlayer',
                (value) => !hasCardPlayerChoice || value === 0 || !!value // Si la liste n'est pas affichée ou si un participant est sélectionné le contrôle est valide
            ),
            name: Yup.string().when('cardPlayerId', {
                is: (cardPlayerId) => !cardPlayerId, // Si la carte n'est pas rattachée à un participant existant alors le nom est obligatoire
                then: (schema) => schema.required('errors.invalidName')
            }),
            points: Yup.number()
                .typeError('errors.invalidPoints')
                .required('errors.invalidPoints')
                .min(
                    !rights.isSuperAdmin || modalOptionsPlayer.action === EnumAction.CREATE ? 0 : -currentPlayer?.points,
                    'errors.invalidPoints'
                ),
            ...(modalOptionsPlayer.action === EnumAction.UPDATE && {
                giveaway: Yup.number()
                    .nullable()
                    // Don > 0 si un joueur est sélectionné
                    .test('giveaway-pair', 'errors.invalidGiveaway', function (value) {
                        const { giveawayPlayerId } = this.parent;
                        return !giveawayPlayerId || value > 0;
                    })
                    // Points restants
                    .test('giveaway-remaining', 'errors.invalidGiveawayRemaining', function (value) {
                        const { points } = this.parent;
                        const delta = Number.parseInt(points, 10);
                        const giveaway = Number.parseInt(value, 10) || 0;
                        return currentPlayer.points + delta - giveaway >= 0;
                    }),
                giveawayPlayerId: Yup.mixed()
                    .nullable()
                    // Joueur sélectionné si don > 0
                    .test('giveawayPlayerId-pair', 'errors.invalidGiveawayPlayer', function (value) {
                        const { giveaway } = this.parent;
                        return giveaway <= 0 || !!value;
                    })
            })
        });
    }, [modalOptionsPlayer.playerId, modalOptionsPlayer.action, modalOptionsPlayer.cardCode, players, rights]);

    /**
     * Schéma de validation Yup des récompenses
     */
    const rewardValidationSchema = useMemo(() => {
        const currentPlayer = players.find((p) => p.id === modalOptionsReward.playerId);

        return Yup.object({
            giftId: Yup.mixed()
                .required('errors.invalidGift')
                // Nombre de points suffisant
                .test('gift-points', 'errors.invalidGiftPoints', (value) =>
                    gifts.some((g) => g.id === value && g.remainingQuantity > 0 && g.value <= currentPlayer.points)
                )
        });
    }, [modalOptionsReward.playerId, gifts, players]);

    /**
     * Formik édition
     */
    const formEdition = useFormik({
        initialValues: initialEditionValues,
        validationSchema: editionValidationSchema,
        onSubmit: (values) => handleSubmitEdition(values)
    });

    /**
     * Formik cadeau
     */
    const formGift = useFormik({
        initialValues: initialGiftValues,
        validationSchema: giftValidationSchema,
        onSubmit: (values) => handleSubmitGift(values)
    });

    /**
     * Formik participant
     */
    const formPlayer = useFormik({
        initialValues: initialPlayerValues,
        validationSchema: playerValidationSchema,
        onSubmit: (values) => (values.cardPlayerId ? handleSubmitCard(values) : handleSubmitPlayer(values))
    });

    /**
     * Formik récompense
     */
    const formReward = useFormik({
        initialValues: initialRewardValues,
        validationSchema: rewardValidationSchema,
        onSubmit: (values) => handleSubmitReward(values)
    });

    /**
     * Lancement initial de la page (à chaque changement d'id)
     */
    useEffect(() => {
        const editionsService = new EditionsService();
        const giftsService = new GiftsService();
        const playersService = new PlayersService();

        const subscriptionEdition = editionsService.getEdition(id);
        const subscriptionGifts = giftsService.getEditionGifts(id);
        const subscriptionPlayers = playersService.getEditionPlayers(id);

        combineLatest([subscriptionEdition, subscriptionGifts, subscriptionPlayers])
            .pipe(
                map(([dataEdition, dataGifts, dataPlayers]) => {
                    setEdition(dataEdition.response.data);
                    setGifts(processGiftsData(dataGifts.response.data));
                    setPlayers(processPlayersData(dataPlayers.response.data));
                }),
                take(1),
                catchError((err) => {
                    setMessage({ code: err?.response?.message, type: err?.response?.status });
                    return of();
                }),
                finalize(() => {
                    setIsLoading(false);
                })
            )
            .subscribe();
    }, [id]);

    /**
     * Mise à jour depuis le SSE seulement si les données sont différentes
     */
    useEffect(() => {
        // Mise à jour des cadeaux depuis le SSE
        if (events?.gifts) {
            setGifts((prev) => {
                const next = processGiftsData(events.gifts);
                return JSON.stringify(prev) !== JSON.stringify(next) ? next : prev;
            });
        }

        // Mise à jour des participants depuis le SSE
        if (events?.players) {
            setPlayers((prev) => {
                const next = processPlayersData(events.players);
                return JSON.stringify(prev) !== JSON.stringify(next) ? next : prev;
            });
        }
    }, [events]);

    /**
     * Si un message d'authentification est défini on l'affiche
     */
    useEffect(() => {
        // Message venant du AuthContext (connexion / déconnexion)
        if (authMessage) {
            setMessage(authMessage);
            setAuthMessage(null);
        }
    }, [authMessage, setAuthMessage]);

    /**
     * Récupération du code d'une carte scannée
     */
    useEffect(() => {
        const cardCode = searchParams.get('card');

        if (cardCode !== null) {
            setScannedCode(cardCode);

            // Retrait du code de l'URL pour ne pas être rejoué à l'actualisation de la page
            const newSearchParams = new URLSearchParams(searchParams);
            newSearchParams.delete('card');
            setSearchParams(newSearchParams, { replace: true });
        }
    }, [searchParams]);

    /**
     * Traitement de la carte scannée une fois l'édition chargée
     */
    useEffect(() => {
        if (scannedCode !== null && !isLoading && edition?.id === Number(id)) {
            handleScannedCard(scannedCode);
        }
    }, [scannedCode, isLoading, edition]);

    /**
     * Mise à jour du formulaire de l'édition aux changements de sa modale
     */
    useEffect(() => {
        // Initialisation à l'ouverture de la modale
        if (modalOptionsEdition.isOpen && edition) {
            formEdition.setValues({
                location: edition.location,
                startDate: getDayFromDate(edition.startDate),
                startTime: getLocalizedTime(edition.startDate),
                endTime: getLocalizedTime(edition.endDate),
                picture: edition.picture,
                pictureAction: null,
                theme: edition.theme,
                description: edition.description,
                challenge: edition.challenge
            });
        }

        // Réinitialisation à la fermeture de la modale
        if (!modalOptionsEdition.isOpen) {
            formEdition.resetForm();
        }
    }, [modalOptionsEdition.isOpen, edition]);

    /**
     * Mise à jour du formulaire du cadeau aux changements de sa modale
     */
    useEffect(() => {
        // Initialisation à l'ouverture de la modale
        if (modalOptionsGift.isOpen && modalOptionsGift.giftId) {
            const currentGift = gifts.find((g) => g.id === modalOptionsGift.giftId);

            currentGift &&
                formGift.setValues({
                    id: currentGift.id,
                    name: currentGift.name,
                    value: currentGift.value,
                    quantity: currentGift.quantity
                });
        }

        // Réinitialisation à la fermeture de la modale
        if (!modalOptionsGift.isOpen) {
            formGift.resetForm();
        }
    }, [modalOptionsGift.isOpen, modalOptionsGift.giftId]);

    /**
     * Mise à jour du formulaire du participant aux changements de sa modale
     */
    useEffect(() => {
        // Initialisation à l'ouverture de la modale
        if (modalOptionsPlayer.isOpen && modalOptionsPlayer.playerId) {
            const currentPlayer = players.find((g) => g.id === modalOptionsPlayer.playerId);

            currentPlayer &&
                formPlayer.setValues({
                    id: currentPlayer.id,
                    name: currentPlayer.name,
                    points: 0,
                    giveaway: 0,
                    giveawayPlayerId: '',
                    cardPlayerId: ''
                });
        }

        // Réinitialisation à la fermeture de la modale
        if (!modalOptionsPlayer.isOpen) {
            formPlayer.resetForm();
        }
    }, [modalOptionsPlayer.isOpen, modalOptionsPlayer.playerId]);

    /**
     * Mise à jour du formulaire de récompense aux changements de sa modale
     */
    useEffect(() => {
        // Initialisation à l'ouverture de la modale
        if (modalOptionsReward.isOpen && modalOptionsReward.playerId) {
            const currentPlayer = players.find((g) => g.id === modalOptionsReward.playerId);

            currentPlayer &&
                formReward.setValues({
                    giftId: '',
                    playerId: currentPlayer.id
                });
        }

        // Réinitialisation à la fermeture de la modale
        if (!modalOptionsReward.isOpen) {
            formReward.resetForm();
        }
    }, [modalOptionsReward.isOpen, modalOptionsReward.playerId]);

    /**
     * Enrichit les données participants avec la couleur
     * @param {*} playersData Données participants
     * @returns Données participants enrichies
     */
    const processPlayersData = (playersData) => {
        return playersData.map((player) => ({
            ...player,
            color: getIconColor(player.name)
        }));
    };

    /**
     * Enrichit les données cadeaux avec la couleur
     * @param {*} giftsData Données cadeaux
     * @returns Données cadeaux enrichies
     */
    const processGiftsData = (giftsData) => {
        return giftsData.map((gift) => ({
            ...gift,
            color: getIconColor(gift.name)
        }));
    };

    /**
     * Traitement d'une carte scannée : ouverture de la modale pour création ou rattachement utilisateur ou consultation
     * @param {*} code Code carte
     */
    const handleScannedCard = (code) => {
        setScannedCode(null);

        const cardsService = new CardsService();

        cardsService
            .getCardStatus(edition.id, code)
            .pipe(
                map((dataCard) => {
                    if (dataCard.response.data.isFree) {
                        // Utilisateur connecté, carte libre : inscription d'un nouveau participant ou rattachement à un participant existant
                        setModalOptionsPlayer({
                            action: EnumAction.CREATE,
                            playerId: null,
                            cardCode: code,
                            isOpen: true,
                            message: null
                        });
                    } else if (canManageEdition) {
                        // Utilisateur connecté, carte trouvée : saisie des points du participant
                        setModalOptionsPlayer({
                            action: EnumAction.UPDATE,
                            playerId: dataCard.response.data.playerId,
                            cardCode: null,
                            isOpen: true,
                            message: null
                        });
                    } else {
                        // Utilisateur non connecté, carte trouvée : consultation des cadeaux du participant
                        setModalOptionsReward({
                            playerId: dataCard.response.data.playerId,
                            isOpen: true,
                            message: null
                        });
                    }
                }),
                take(1),
                catchError((err) => {
                    // Carte invalide, inconnue, participant inconnu... : redirection vers l'accueil avec message
                    navigate('/', {
                        state: {
                            navMessage: { code: err?.response?.message, type: err?.response?.status }
                        }
                    });
                    return of();
                })
            )
            .subscribe();
    };

    /**
     * Ouverture/fermeture de la modale du QR Code
     * @param {*} url URL encodée dans le QR code (édition ou participant)
     * @param {*} action Bouton d'action { icon, label, data } affiché sous le QR code
     * @param {*} text1 Texte principal affiché sous le QR code
     * @param {*} text2 Texte secondaire affiché sous le texte principal
     * @param {*} badge Badge affiché sous le texte
     */
    const openCloseQrCodeModal = (url = null, action = null, text1 = null, text2 = null, badge = null) => {
        // Ouverture ou fermeture
        setModalOptionsQrCode((prev) => ({
            url: url,
            action: action,
            text1: text1,
            text2: text2,
            badge: badge,
            isOpen: !prev.isOpen
        }));
    };

    /**
     * Ouvre la modale du QR code de l'édition
     */
    const handleOpenEditionQrCode = () => {
        openCloseQrCodeModal(
            editionUrl,
            null,
            t('edition.editionYear', { year: new Date(edition.startDate).getFullYear() }),
            edition.location,
            edition.theme
                ? {
                      icon: <FaStar size={16} />,
                      label: edition.theme
                  }
                : null
        );
    };

    /**
     * Ferme la modale d'où l'on vient (participant ou cadeaux) puis ouvre la modale du QR code de la carte du participant
     * @param {*} player Participant
     * @param {*} closeModal Fonction de fermeture de la modale en cours
     */
    const handleOpenPlayerQrCode = (player, closeModal) => {
        closeModal();
        openCloseQrCodeModal(
            getCardUrl(edition.id, player.cardCode),
            null,
            player.name,
            t(player.points === 1 ? 'edition.countPoint' : 'edition.countPoints', { count: player.points }),
            null
        );
    };

    /**
     * Détermine une couleur d'icône en fonction du texte fourni
     * @param {*} text Texte
     * @returns Couleur
     */
    const getIconColor = (text) => {
        const colors = [
            '#2563eb',
            '#7c3aed',
            '#059669',
            '#dc2626',
            '#d97706',
            '#0891b2',
            '#9333ea',
            '#16a34a',
            '#e11d48',
            '#0369a1',
            '#b45309',
            '#1d4ed8'
        ];

        return colors[text.charCodeAt(0) % colors.length];
    };

    /**
     * Ouverture/fermeture de la modale de modification d'édition
     * @param {*} action Action à réaliser
     */
    const openCloseEditionModal = (action = null) => {
        // Ouverture ou fermeture
        setModalOptionsEdition((prev) => ({
            ...prev,
            action: action,
            isOpen: !prev.isOpen,
            message: null
        }));
    };

    /**
     * Modification de l'édition
     * @param {*} values Données du formulaire
     */
    const handleSubmitEdition = (values) => {
        setMessage(null);
        setIsSubmitting(true);
        setModalOptionsEdition((prev) => ({ ...prev, message: null }));

        // Formatage des données
        const body = formatDataEdition(values);

        const editionsService = new EditionsService();

        editionsService
            .updateEdition(edition?.id, body)
            .pipe(
                map((dataEdition) => {
                    setMessage({ code: dataEdition.response.message, type: dataEdition.response.status });
                }),
                switchMap(() => editionsService.getEdition(edition?.id)),
                map((newDataEdition) => {
                    openCloseEditionModal();
                    setEdition(newDataEdition.response.data);
                }),
                take(1),
                catchError((err) => {
                    setModalOptionsEdition((prev) => ({
                        ...prev,
                        message: { code: err?.response?.message, type: err?.response?.status }
                    }));
                    return of();
                }),
                finalize(() => {
                    setIsSubmitting(false);
                })
            )
            .subscribe();
    };

    /**
     * Formate les données édition
     * @param {*} values Données du formulaire
     * @returns Données formatées
     */
    const formatDataEdition = (values) => {
        const formData = new FormData();

        // Champs textes
        Object.entries(values).forEach(([key, value]) => {
            if (key !== 'picture' && value) {
                formData.append(key, value);
            }
        });

        // Images (s'il y a une image à traiter)
        if (values.pictureAction === EnumAction.CREATE && values.picture) {
            formData.append('picture', values.picture);
        }

        return formData;
    };

    /**
     * Ouverture/fermeture de la modale de modification de participant
     * @param {*} action Action à réaliser
     * @param {*} playerId Identifiant participant
     */
    const openClosePlayerModal = (action = null, playerId = null) => {
        // Ouverture ou fermeture
        setModalOptionsPlayer((prev) => ({
            ...prev,
            action: action,
            playerId: playerId,
            cardCode: null,
            isOpen: !prev.isOpen,
            message: null
        }));
    };

    /**
     * Validation de la modale participant (création ou modification)
     * @param {*} values Données du formulaire
     */
    const handleSubmitPlayer = (values) => {
        setMessage(null);

        const playersService = new PlayersService();

        let subscriptionPlayers = null;

        switch (modalOptionsPlayer?.action) {
            case EnumAction.CREATE:
                setIsSubmitting(true);
                setModalOptionsPlayer((prev) => ({ ...prev, message: null }));

                subscriptionPlayers = playersService.createPlayer(edition?.id, {
                    name: values.name,
                    points: values.points,
                    cardCode: modalOptionsPlayer?.cardCode
                });
                break;
            case EnumAction.UPDATE:
                setIsSubmitting(true);
                setModalOptionsPlayer((prev) => ({ ...prev, message: null }));

                subscriptionPlayers = playersService.updatePlayer(values.id, {
                    name: values.name,
                    points: values.points,
                    giveaway: values.giveaway || 0,
                    giveawayPlayerId: values.giveawayPlayerId
                });
                break;
        }

        subscriptionPlayers
            ?.pipe(
                map((dataPlayer) => {
                    setMessage({ code: dataPlayer.response.message, type: dataPlayer.response.status });
                }),
                switchMap(() => playersService.getEditionPlayers(edition?.id)),
                map((dataPlayers) => {
                    openClosePlayerModal();
                    setPlayers(processPlayersData(dataPlayers.response.data));
                }),
                take(1),
                catchError((err) => {
                    setModalOptionsPlayer((prev) => ({
                        ...prev,
                        message: { code: err?.response?.message, type: err?.response?.status }
                    }));
                    return of();
                }),
                finalize(() => {
                    setIsSubmitting(false);
                })
            )
            .subscribe();
    };

    /**
     * Validation de la modale participant (via rattachement d'un QR code)
     * @param {*} values Données du formulaire
     */
    const handleSubmitCard = (values) => {
        const cardCode = modalOptionsPlayer?.cardCode;
        const attachedPlayer = players.find((p) => p.id === values.cardPlayerId);

        const data = { player: attachedPlayer, points: values.points, cardCode: cardCode };

        // Si le participant a déjà un QR code, la modale de confirmation de son remplacement s'affiche, sinon on le rattache directement
        if (attachedPlayer.cardCode) {
            openClosePlayerModal();
            openCloseConfirmModal({
                content: t('edition.attachCard', { name: attachedPlayer.name }),
                action: 'attachCard',
                data: data
            });
        } else {
            handleAttachCard(data);
        }
    };

    /**
     * Rattachement du QR code scanné à un participant existant (remplace son QR code actuel s'il en possède un)
     * @param {*} data Participant, points saisis et code du QR code
     */
    const handleAttachCard = (data) => {
        setMessage(null);
        setIsSubmitting(true);

        // La modale visible est celle de confirmation si elle est ouverte, sinon c'est la modale participant
        modalOptionsConfirm.isOpen
            ? setModalOptionsConfirm((prev) => ({ ...prev, message: null }))
            : setModalOptionsPlayer((prev) => ({ ...prev, message: null }));

        const playersService = new PlayersService();

        // Modification du participant existant avec les données saisies (pas de don de points à la création)
        playersService
            .updatePlayer(data.player.id, {
                name: data.player.name,
                points: data.points,
                giveaway: 0,
                giveawayPlayerId: 0,
                cardCode: data.cardCode
            })
            .pipe(
                map((dataPlayer) => {
                    setMessage({ code: dataPlayer.response.message, type: dataPlayer.response.status });
                }),
                switchMap(() => playersService.getEditionPlayers(edition?.id)),
                map((dataPlayers) => {
                    modalOptionsConfirm.isOpen ? openCloseConfirmModal() : openClosePlayerModal();
                    setPlayers(processPlayersData(dataPlayers.response.data));
                }),
                take(1),
                catchError((err) => {
                    // Message d'erreur dans la modale (si elle est ouverte) ou sur la page
                    const errorMessage = { code: err?.response?.message, type: err?.response?.status };

                    modalOptionsConfirm.isOpen
                        ? setModalOptionsConfirm((prev) => ({ ...prev, message: errorMessage }))
                        : setModalOptionsPlayer((prev) => ({ ...prev, message: errorMessage }));
                    return of();
                }),
                finalize(() => {
                    setIsSubmitting(false);
                })
            )
            .subscribe();
    };

    /**
     * Ouverture/fermeture de la modale de modification de cadeau
     * @param {*} action Action à réaliser
     * @param {*} giftId Identifiant cadeau
     */
    const openCloseGiftModal = (action = null, giftId = null) => {
        // Ouverture ou fermeture
        setModalOptionsGift((prev) => ({
            ...prev,
            action: action,
            giftId: giftId,
            isOpen: !prev.isOpen,
            message: null
        }));
    };

    /**
     * Création ou modification d'un cadeau
     * @param {*} values Données du formulaire
     */
    const handleSubmitGift = (values) => {
        setMessage(null);

        const giftsService = new GiftsService();

        let subscriptionGifts = null;

        switch (modalOptionsGift?.action) {
            case EnumAction.CREATE:
                setIsSubmitting(true);
                setModalOptionsGift((prev) => ({ ...prev, message: null }));

                subscriptionGifts = giftsService.createGift(edition?.id, {
                    name: values.name,
                    value: values.value,
                    quantity: values.quantity
                });
                break;
            case EnumAction.UPDATE:
                setIsSubmitting(true);
                setModalOptionsGift((prev) => ({ ...prev, message: null }));

                subscriptionGifts = giftsService.updateGift(values.id, {
                    name: values.name,
                    value: values.value,
                    quantity: values.quantity
                });
                break;
        }

        subscriptionGifts
            ?.pipe(
                map((dataGift) => {
                    setMessage({ code: dataGift.response.message, type: dataGift.response.status });
                }),
                switchMap(() => giftsService.getEditionGifts(edition?.id)),
                map((dataGifts) => {
                    openCloseGiftModal();
                    setGifts(processGiftsData(dataGifts.response.data));
                }),
                take(1),
                catchError((err) => {
                    setModalOptionsGift((prev) => ({
                        ...prev,
                        message: { code: err?.response?.message, type: err?.response?.status }
                    }));
                    return of();
                }),
                finalize(() => {
                    setIsSubmitting(false);
                })
            )
            .subscribe();
    };

    /**
     * Ouverture/fermeture de la modale d'attribution de cadeau
     * @param {*} playerId Identifiant participant
     */
    const openCloseRewardModal = (playerId = null) => {
        // Ouverture ou fermeture
        setModalOptionsReward((prev) => ({
            ...prev,
            playerId: playerId,
            isOpen: !prev.isOpen,
            message: null
        }));
    };

    /**
     * Attribution d'un cadeau à un participant
     * @param {*} values Données du formulaire
     */
    const handleSubmitReward = (values) => {
        setMessage(null);
        setIsSubmitting(true);
        setModalOptionsReward((prev) => ({ ...prev, message: null }));

        const rewardsService = new RewardsService();
        const giftsService = new GiftsService();
        const playersService = new PlayersService();

        const subscriptionRewards = rewardsService.createReward(values.giftId, values.playerId);
        const subscriptionGifts = giftsService.getEditionGifts(edition?.id);
        const subscriptionPlayers = playersService.getEditionPlayers(edition?.id);

        subscriptionRewards
            .pipe(
                map((dataReward) => {
                    setMessage({ code: dataReward.response.message, type: dataReward.response.status });
                }),
                switchMap(() => forkJoin([subscriptionGifts, subscriptionPlayers])),
                map(([dataGifts, dataPlayers]) => {
                    openCloseRewardModal();
                    setGifts(processGiftsData(dataGifts.response.data));
                    setPlayers(processPlayersData(dataPlayers.response.data));
                }),
                take(1),
                catchError((err) => {
                    setModalOptionsReward((prev) => ({
                        ...prev,
                        message: { code: err?.response?.message, type: err?.response?.status }
                    }));
                    return of();
                }),
                finalize(() => {
                    setIsSubmitting(false);
                })
            )
            .subscribe();
    };

    /**
     * Ouverture/fermeture de la modale de confirmation
     * @param {*} confirmOptions Données modale de confirmation
     */
    const openCloseConfirmModal = (confirmOptions) => {
        // Ouverture ou fermeture
        if (confirmOptions) {
            setModalOptionsConfirm({
                content: confirmOptions.content,
                action: confirmOptions.action,
                data: confirmOptions.data,
                isOpen: !modalOptionsConfirm.isOpen,
                message: null
            });
        } else {
            setModalOptionsConfirm({
                content: '',
                action: null,
                data: null,
                isOpen: false,
                message: null
            });
        }
    };

    /**
     * Ouvre la modale de suppression d'édition
     */
    const handleConfirmDeleteEdition = () => {
        // Ouverture de la modale de confirmation
        openCloseConfirmModal({
            content: t('edition.deleteEdition', {
                year: new Date(edition?.startDate).getFullYear(),
                location: edition?.location
            }),
            action: 'deleteEdition',
            data: null
        });
    };

    /**
     * Méthode centralisée d'action à la confirmation
     */
    const handleConfirmAction = () => {
        switch (modalOptionsConfirm?.action) {
            case 'attachCard':
                return handleAttachCard(modalOptionsConfirm.data);
            case 'deleteEdition':
                return handleDeleteEdition();
            case 'deleteGift':
                return handleDeleteGift(modalOptionsConfirm.data);
            case 'deletePlayer':
                return handleDeletePlayer(modalOptionsConfirm.data);
            case 'deleteReward':
                return handleDeleteReward(modalOptionsConfirm.data);
            default:
                return;
        }
    };

    /**
     * Suppression de l'édition
     */
    const handleDeleteEdition = () => {
        setMessage(null);
        setIsSubmitting(true);
        setModalOptionsConfirm((prev) => ({ ...prev, message: null }));

        const editionsService = new EditionsService();

        editionsService
            .deleteEdition(edition?.id)
            .pipe(
                map((dataEdition) => {
                    // Fermeture modale de confirmation
                    openCloseConfirmModal();

                    // Redirection avec message
                    navigate('/', {
                        state: {
                            navMessage: { code: dataEdition.response.message, type: dataEdition.response.status }
                        }
                    });
                }),
                take(1),
                catchError((err) => {
                    setModalOptionsConfirm((prev) => ({
                        ...prev,
                        message: { code: err?.response?.message, type: err?.response?.status }
                    }));
                    return of();
                }),
                finalize(() => {
                    setIsSubmitting(false);
                })
            )
            .subscribe();
    };

    /**
     * Suppression d'un cadeau
     * @param {*} giftId Identifiant cadeau
     */
    const handleDeleteGift = (giftId) => {
        setMessage(null);
        setIsSubmitting(true);
        setModalOptionsConfirm((prev) => ({ ...prev, message: null }));

        const giftsService = new GiftsService();

        giftsService
            .deleteGift(giftId)
            .pipe(
                map((dataGift) => {
                    setMessage({ code: dataGift.response.message, type: dataGift.response.status });
                }),
                switchMap(() => giftsService.getEditionGifts(edition?.id)),
                map((dataGifts) => {
                    openCloseConfirmModal();
                    setGifts(processGiftsData(dataGifts.response.data));
                }),
                take(1),
                catchError((err) => {
                    setModalOptionsConfirm((prev) => ({
                        ...prev,
                        message: { code: err?.response?.message, type: err?.response?.status }
                    }));
                    return of();
                }),
                finalize(() => {
                    setIsSubmitting(false);
                })
            )
            .subscribe();
    };

    /**
     * Suppression d'un participant
     * @param {*} playerId Identifiant participant
     */
    const handleDeletePlayer = (playerId) => {
        setMessage(null);
        setIsSubmitting(true);
        setModalOptionsConfirm((prev) => ({ ...prev, message: null }));

        const playersService = new PlayersService();

        playersService
            .deletePlayer(playerId)
            .pipe(
                map((dataPlayer) => {
                    setMessage({ code: dataPlayer.response.message, type: dataPlayer.response.status });
                }),
                switchMap(() => playersService.getEditionPlayers(edition?.id)),
                map((dataPlayers) => {
                    openCloseConfirmModal();
                    setPlayers(processPlayersData(dataPlayers.response.data));
                }),
                take(1),
                catchError((err) => {
                    setModalOptionsConfirm((prev) => ({
                        ...prev,
                        message: { code: err?.response?.message, type: err?.response?.status }
                    }));
                    return of();
                }),
                finalize(() => {
                    setIsSubmitting(false);
                })
            )
            .subscribe();
    };

    /**
     * Suppression d'un cadeau d'un participant
     * @param {*} rewardId Identifiant récompense
     */
    const handleDeleteReward = (rewardId) => {
        setMessage(null);
        setIsSubmitting(true);
        setModalOptionsConfirm((prev) => ({ ...prev, message: null }));

        const rewardsService = new RewardsService();
        const giftsService = new GiftsService();
        const playersService = new PlayersService();

        const subscriptionRewards = rewardsService.deleteReward(rewardId);
        const subscriptionGifts = giftsService.getEditionGifts(edition?.id);
        const subscriptionPlayers = playersService.getEditionPlayers(edition?.id);

        subscriptionRewards
            .pipe(
                map((dataReward) => {
                    setMessage({ code: dataReward.response.message, type: dataReward.response.status });
                }),
                switchMap(() => forkJoin([subscriptionGifts, subscriptionPlayers])),
                map(([dataGifts, dataPlayers]) => {
                    openCloseConfirmModal();
                    setGifts(processGiftsData(dataGifts.response.data));
                    setPlayers(processPlayersData(dataPlayers.response.data));
                }),
                take(1),
                catchError((err) => {
                    setModalOptionsConfirm((prev) => ({
                        ...prev,
                        message: { code: err?.response?.message, type: err?.response?.status }
                    }));
                    return of();
                }),
                finalize(() => {
                    setIsSubmitting(false);
                })
            )
            .subscribe();
    };

    return (
        <div>
            {isLoading ? (
                <div className="d-flex align-items-center justify-content-center layout-spinner-centered">
                    <Spinner animation="border" role="status" variant="light" />
                </div>
            ) : (
                <>
                    {/* Image */}
                    {edition?.picture && (
                        <div className="edition-picture-wrapper">
                            <Image
                                src={`${import.meta.env.VITE_API_URL}/serve-file/editions?file=${encodeURIComponent(edition.picture)}`}
                                alt={edition.picture}
                                className="edition-picture"
                            />
                        </div>
                    )}

                    {/* Contenu */}
                    <div className="position-relative z-2">
                        {/* Message */}
                        {message && <Message code={message.code} params={message.params} type={message.type} setMessage={setMessage} />}

                        {/* Edition */}
                        {edition && (
                            <>
                                {/* Titre, thème & QR Code*/}
                                <h1 className="d-flex align-items-center justify-content-between gap-2 edition-title">
                                    {/* Titre */}
                                    <span className="d-flex align-items-center gap-2">
                                        <FaComputer size={30} />
                                        {t('edition.editionTitle', {
                                            year: new Date(edition.startDate).getFullYear(),
                                            location: edition.location
                                        })}
                                    </span>

                                    {/* QR Code */}
                                    <Button className="edition-title-button" onClick={handleOpenEditionQrCode} disabled={isSubmitting}>
                                        <LuQrCode size={30} />
                                    </Button>
                                </h1>

                                {/* Thème */}
                                {edition.theme && (
                                    <div className="d-flex align-items-center gap-2 mb-2 mx-auto rounded edition-title-badge">
                                        <FaStar size={16} />
                                        {edition.theme}
                                    </div>
                                )}

                                {/* Onglets */}
                                <Tabs variant="underline" defaultActiveKey="players" id="edition-tabs" className="mb-3 page-tabs" justify>
                                    {/* Participants */}
                                    <Tab eventKey="players" title={t('edition.players')}>
                                        <EditionPlayers
                                            rights={rights}
                                            canManageEdition={canManageEdition}
                                            players={players}
                                            onOpenPlayerModal={openClosePlayerModal}
                                            onOpenRewardModal={openCloseRewardModal}
                                            onConfirm={openCloseConfirmModal}
                                            isSubmitting={isSubmitting}
                                        />
                                    </Tab>

                                    {/* Cadeaux */}
                                    <Tab eventKey="gifts" title={t('edition.gifts')}>
                                        <EditionGifts
                                            rights={rights}
                                            canManageEdition={canManageEdition}
                                            gifts={gifts}
                                            onOpen={openCloseGiftModal}
                                            onConfirm={openCloseConfirmModal}
                                            isSubmitting={isSubmitting}
                                        />
                                    </Tab>

                                    {/* A propos */}
                                    <Tab eventKey="about" title={t('edition.about')}>
                                        <EditionAbout
                                            rights={rights}
                                            edition={edition}
                                            onOpen={openCloseEditionModal}
                                            onConfirm={handleConfirmDeleteEdition}
                                            isSubmitting={isSubmitting}
                                        />
                                    </Tab>
                                </Tabs>

                                {/* Modale de modification/suppression d'édition */}
                                {rights.isSuperAdmin && formEdition && modalOptionsEdition.isOpen && (
                                    <EditionModal
                                        formData={formEdition}
                                        modalOptions={modalOptionsEdition}
                                        setModalOptions={setModalOptionsEdition}
                                        onClose={openCloseEditionModal}
                                        isSubmitting={isSubmitting}
                                    />
                                )}

                                {/* Modale de création/modification de cadeau */}
                                {canManageEdition && formGift && modalOptionsGift.isOpen && (
                                    <GiftModal
                                        gift={gifts.find((g) => g.id === modalOptionsGift.giftId)}
                                        formData={formGift}
                                        modalOptions={modalOptionsGift}
                                        setModalOptions={setModalOptionsGift}
                                        onClose={openCloseGiftModal}
                                        isSubmitting={isSubmitting}
                                    />
                                )}

                                {/* Modale de création/modification de participant */}
                                {canManageEdition && formPlayer && modalOptionsPlayer.isOpen && (
                                    <PlayerModal
                                        rights={rights}
                                        player={players.find((p) => p.id === modalOptionsPlayer.playerId)}
                                        players={players}
                                        formData={formPlayer}
                                        modalOptions={modalOptionsPlayer}
                                        setModalOptions={setModalOptionsPlayer}
                                        onOpenQrCode={(p) => handleOpenPlayerQrCode(p, openClosePlayerModal)}
                                        onClose={openClosePlayerModal}
                                        isSubmitting={isSubmitting}
                                    />
                                )}

                                {/* Modale d'attribution de cadeau à un participant */}
                                {formReward && modalOptionsReward.isOpen && (
                                    <RewardModal
                                        rights={rights}
                                        canManageEdition={canManageEdition}
                                        player={players.find((p) => p.id === modalOptionsReward.playerId)}
                                        gifts={gifts}
                                        formData={formReward}
                                        modalOptions={modalOptionsReward}
                                        setModalOptions={setModalOptionsReward}
                                        onOpenQrCode={(p) => handleOpenPlayerQrCode(p, openCloseRewardModal)}
                                        onClose={openCloseRewardModal}
                                        onConfirm={openCloseConfirmModal}
                                        isSubmitting={isSubmitting}
                                    />
                                )}

                                {/* Modale QR Code */}
                                {edition && modalOptionsQrCode.isOpen && modalOptionsQrCode.url && (
                                    <QrCodeModal
                                        modalOptions={modalOptionsQrCode}
                                        onClose={openCloseQrCodeModal}
                                        isSubmitting={isSubmitting}
                                    />
                                )}

                                {/* Modale de confirmation */}
                                {canManageEdition && modalOptionsConfirm.isOpen && (
                                    <ConfirmModal
                                        modalOptions={modalOptionsConfirm}
                                        setModalOptions={setModalOptionsConfirm}
                                        onClose={openCloseConfirmModal}
                                        onConfirmAction={handleConfirmAction}
                                        isSubmitting={isSubmitting}
                                    />
                                )}
                            </>
                        )}
                    </div>
                </>
            )}
        </div>
    );
};

export default Edition;

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';

import { useFormik } from 'formik';
import * as Yup from 'yup';

import { Badge, Dropdown, Image } from 'react-bootstrap';
import { FaUserCircle } from 'react-icons/fa';
import { IoLogOutOutline, IoSettingsOutline } from 'react-icons/io5';
import { LuQrCode } from 'react-icons/lu';

import ndiConnectLogo from '../../../assets/images/ndi-connect.webp';

import { ConnectionModal } from '../../../components/modals';
import { SearchBar } from '../../../components/shared';

import { useAuth } from '../../../utils/context/AuthContext';

import './NavBar.css';

// Valeurs initiales des formulaires
const initialConnectionValues = {
    login: '',
    password: ''
};

/**
 * Barre de navigation
 */
const NavBar = () => {
    // Router
    const { pathname } = useLocation();
    const navigate = useNavigate();

    // Contexte
    const { auth, rights, setAuthMessage, login, logout } = useAuth();

    // Traductions
    const { t } = useTranslation();

    // Local states
    const dropdownRef = useRef(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [modalOptionsConnection, setModalOptionsConnection] = useState({
        isOpen: false,
        message: null
    });
    const [showDropdown, setShowDropdown] = useState(false);

    // Constantes
    const redirectPages = ['/settings', '/qrcodes'];

    /**
     * Affecte un évènement lors du clic en dehors de la zone
     */
    useEffect(() => {
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    /**
     * Réinitialisation à l'ouverture/fermeture de la modale connexion
     */
    useEffect(() => {
        formConnection.resetForm();
    }, [modalOptionsConnection.isOpen]);

    /**
     * Schéma de validation Yup de connexion
     */
    const connectionValidationSchema = useMemo(() => {
        return Yup.object({
            login: Yup.string().required('errors.invalidLogin'),
            password: Yup.string().required('errors.invalidPassword')
        });
    }, []);

    /**
     * Formik connexion
     */
    const formConnection = useFormik({
        initialValues: initialConnectionValues,
        validationSchema: connectionValidationSchema,
        onSubmit: (values) => handleSubmitLogin(values)
    });

    /**
     * Ferme le menu utilisateur au clic en dehors
     * @param {*} e Evènement
     */
    const handleClickOutside = (e) => {
        if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
            setShowDropdown(false);
        }
    };

    /**
     * Ferme le menu utilisateur à la redirection
     */
    const handleRedirect = (page) => {
        setShowDropdown(false);
        navigate(`/${page}`);
    };

    /**
     * Ouverture/fermeture de la modale de connexion
     */
    const openCloseConnectionModal = () => {
        // Ouverture ou fermeture
        setModalOptionsConnection((prev) => ({
            ...prev,
            isOpen: !prev.isOpen,
            message: null
        }));
    };

    /**
     * Connexion
     */
    const handleSubmitLogin = (values) => {
        setIsSubmitting(true);
        setModalOptionsConnection((prev) => ({ ...prev, message: null }));

        // On attend la promesse de connexion pour fermer la modale
        login(values)
            .then((loginMessage) => {
                setAuthMessage(loginMessage);
                openCloseConnectionModal();
            })
            .catch((err) => {
                setModalOptionsConnection((prev) => ({
                    ...prev,
                    message: { code: err?.code, type: err?.type }
                }));
            })
            .finally(() => {
                setIsSubmitting(false);
            });
    };

    /**
     * Déconnexion
     */
    const handleSubmitLogout = () => {
        // On attend la promesse de déconnexion pour rediriger
        logout().then((logoutMessage) => {
            // Redirection avec message ou affichage du message selon la page d'origine
            if (redirectPages.includes(pathname)) {
                navigate('/', {
                    state: {
                        navMessage: logoutMessage
                    }
                });
            } else {
                setAuthMessage(logoutMessage);
            }
        });
    };

    return (
        <nav className="navbar-container">
            <div className="d-flex align-items-center justify-content-between gap-2 content-wrapper">
                {/* Logo & titre */}
                <Link to="/" className="d-flex align-items-center gap-2">
                    {/* Logo */}
                    <Image src={ndiConnectLogo} alt="ndi-connect" title={t('common.home')} className="navbar-logo" />

                    {/* Titre */}
                    <div className="d-flex flex-column navbar-title-container">
                        <span className="navbar-title-1">{t('home.ndi')}</span>
                        <span className="navbar-title-2">{t('home.connect')}</span>
                    </div>
                </Link>

                {/* Barre de recherche */}
                <SearchBar />

                {/* Connexion / menu déroulant */}
                <div ref={dropdownRef}>
                    <div
                        className="navbar-user-wrapper"
                        onClick={() => (auth.isLoggedIn ? setShowDropdown(!showDropdown) : openCloseConnectionModal())}
                    >
                        <FaUserCircle className="navbar-user" />
                        {auth.isLoggedIn && <div className="navbar-user-connected"></div>}
                    </div>

                    {auth.isLoggedIn && (
                        <Dropdown show={showDropdown} align="end">
                            {showDropdown && <div className="navbar-dropdown-triangle"></div>}

                            <Dropdown.Menu className="p-0 navbar-dropdown">
                                {/* Identifiant connecté */}
                                <Dropdown.Item className="p-2 navbar-dropdown-item">
                                    {t('navbar.connectedMessage')}

                                    <Badge pill bg="success" className="fs-6 ms-1">
                                        {auth.login}
                                    </Badge>
                                </Dropdown.Item>

                                {/* Paramètres */}
                                <Dropdown.Item
                                    className="d-flex align-items-center p-2 navbar-dropdown-item"
                                    onClick={() => handleRedirect('settings')}
                                >
                                    <IoSettingsOutline className="me-2" /> {t('navbar.settings')}
                                </Dropdown.Item>

                                {/* QR Codes */}
                                {rights.isAdminOrSuperAdmin && (
                                    <Dropdown.Item
                                        className="d-flex align-items-center p-2 navbar-dropdown-item"
                                        onClick={() => handleRedirect('qrcodes')}
                                    >
                                        <LuQrCode className="me-2" /> {t('navbar.qrCodes')}
                                    </Dropdown.Item>
                                )}

                                {/* Déconnexion */}
                                <Dropdown.Item className="d-flex align-items-center p-2 navbar-dropdown-item" onClick={handleSubmitLogout}>
                                    <IoLogOutOutline className="me-2" /> {t('navbar.disconnect')}
                                </Dropdown.Item>
                            </Dropdown.Menu>
                        </Dropdown>
                    )}
                </div>
            </div>

            {/* Modale de connexion */}
            {modalOptionsConnection.isOpen && (
                <ConnectionModal
                    formData={formConnection}
                    modalOptions={modalOptionsConnection}
                    setModalOptions={setModalOptionsConnection}
                    onClose={openCloseConnectionModal}
                    isSubmitting={isSubmitting}
                />
            )}
        </nav>
    );
};

export default NavBar;

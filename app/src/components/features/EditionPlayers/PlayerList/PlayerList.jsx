import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from 'react-bootstrap';
import { FaAngleRight, FaGift, FaSort, FaTrashCan, FaUser } from 'react-icons/fa6';
import { GiTwoCoins } from 'react-icons/gi';
import { IoGiftSharp } from 'react-icons/io5';

import { TooltipButton } from '../../../../components/shared';

import { EnumAction } from '../../../../enums';

/**
 * Liste des participants
 */
const PlayerList = ({ rights, canManageEdition, players, title, onConfirm, onOpenPlayerModal, onOpenRewardModal, isSubmitting }) => {
    // Traductions
    const { t } = useTranslation();

    // Local states
    const [sortMode, setSortMode] = useState('name');

    /**
     * Change le mode de tri (nom > points > cadeaux)
     */
    const handleToggleSort = () => {
        setSortMode((prev) => {
            if (prev === 'name') {
                return 'points';
            }

            if (prev === 'points') {
                // Vérifie si aucun participant n'a de cadeau
                const noRewards = players.every((p) => (p.rewards?.length ?? 0) === 0);

                // Si aucun cadeau, on passe au nom directement
                return noRewards ? 'name' : 'rewards';
            }

            // Si on était sur rewards, on revient toujours à name
            return 'name';
        });
    };

    /**
     * Participants triés
     */
    const sortedPlayers = useMemo(() => {
        const list = [...(players ?? [])];

        switch (sortMode) {
            // Tri par points
            case 'points':
                return list.sort((a, b) => (b.points !== a.points ? b.points - a.points : a.name.localeCompare(b.name)));

            // Tri par nombre de cadeaux
            case 'rewards':
                return list.sort((a, b) => {
                    const diff = (b.rewards?.length ?? 0) - (a.rewards?.length ?? 0);
                    return diff !== 0 ? diff : a.name.localeCompare(b.name);
                });

            // Tri par nom (par défaut)
            case 'name':
            default:
                return list.sort((a, b) => a.name.localeCompare(b.name));
        }
    }, [players, sortMode]);

    /**
     * Ouvre la modale de suppression de participant
     * @param {*} player Participant
     */
    const handleDelete = (player) => {
        // Ouverture de la modale de confirmation
        onConfirm({
            content: t('edition.deletePlayer', { name: player.name }),
            action: 'deletePlayer',
            data: player.id
        });
    };

    return (
        <>
            {/* Titre & tri */}
            <div className="d-flex align-items-center justify-content-between gap-2">
                <div className="d-flex align-items-center gap-2 edition-subtitle">{title}</div>

                <Button className="d-flex align-items-center p-2 gap-2 edition-sort" onClick={handleToggleSort}>
                    <FaSort size={15} />
                    {sortMode === 'name' && <FaUser size={15} />}
                    {sortMode === 'points' && <GiTwoCoins size={15} />}
                    {sortMode === 'rewards' && <IoGiftSharp size={15} />}
                </Button>
            </div>

            {/* Liste */}
            {sortedPlayers.map((p) => (
                <div key={p.id} className="d-flex align-items-center gap-2 p-2 mt-2 edition-item">
                    {/* Icône */}
                    <div
                        className="d-flex align-items-center justify-content-center edition-item-icon"
                        style={{ backgroundColor: p.color }}
                    >
                        {p.name.charAt(0).toUpperCase()}
                    </div>

                    {/* Participant */}
                    <div className="d-flex flex-column flex-grow-1 edition-item-name">
                        <span className="edition-item-ellipsis-text">{p.name}</span>

                        <div className="d-flex align-items-center gap-2">
                            <span className="d-flex align-items-center gap-1 edition-item-counter">
                                <GiTwoCoins size={18} />
                                {p.points}
                            </span>
                            <span className="d-flex align-items-center gap-1 edition-item-counter">
                                <IoGiftSharp size={15} />
                                {p?.rewards?.length ?? 0}
                            </span>
                        </div>
                    </div>

                    {/* Supression */}
                    {rights.isSuperAdmin && (
                        <TooltipButton
                            tooltip={t('common.delete')}
                            content={<FaTrashCan color={isSubmitting ? 'gray' : 'white'} />}
                            className="edition-item-button"
                            onClick={() => handleDelete(p)}
                            isSubmitting={isSubmitting}
                        />
                    )}

                    {/* Cadeaux */}
                    <TooltipButton
                        tooltip={t('edition.rewards')}
                        content={<FaGift color={isSubmitting ? 'gray' : 'white'} />}
                        className="edition-item-button"
                        onClick={() => onOpenRewardModal(p.id)}
                        isSubmitting={isSubmitting}
                    />

                    {/* Modification */}
                    {canManageEdition && (
                        <TooltipButton
                            tooltip={t('edition.player')}
                            content={<FaAngleRight color={isSubmitting ? 'gray' : 'white'} />}
                            className="edition-item-button"
                            onClick={() => onOpenPlayerModal(EnumAction.UPDATE, p.id)}
                            isSubmitting={isSubmitting}
                        />
                    )}
                </div>
            ))}
        </>
    );
};

export default PlayerList;

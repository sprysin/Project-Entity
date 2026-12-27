import { getSettings } from '../../../desktop/storage';
import ProfileAvatar from '../../common/ProfileAvatar';

/** The player's board piece: the profile picture as a hologram, beamed up from one point on the space. */
export function ExpeditionPawn() {
    const picture = <ProfileAvatar image={getSettings().profileImage} />;
    return <span className="expedition__pawn">
        <span className="expedition__beam" />
        <span className="expedition__spark" />
        <span className="expedition__portrait">
            <svg viewBox="24 38 62 94" aria-hidden="true">
                <path fill="var(--ui-gold)" opacity=".25" d="M27 40H75L83 48V92H35L27 84Z" />
                <path fill="#111" stroke="#ffe08a" strokeWidth="2" d="M29 42H74L81 49V90H36L29 83Z" />
            </svg>
            <span className="expedition__portrait-image">
                <span className="expedition__portrait-picture">{picture}</span>
                <span className="expedition__portrait-slice">{picture}</span>
            </span>
        </span>
    </span>;
}

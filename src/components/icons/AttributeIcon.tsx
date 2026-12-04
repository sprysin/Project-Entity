import { Attribute } from '../../types';
import airIcon from '../../assets/attributes/Air_Attribute.svg';
import darkIcon from '../../assets/attributes/Dark_Attribute.svg';
import earthIcon from '../../assets/attributes/Earth_Attribute.svg';
import electricIcon from '../../assets/attributes/Electric_Attribute.svg';
import fireIcon from '../../assets/attributes/Fire_Attribute.svg';
import lightIcon from '../../assets/attributes/Light_Attribute.svg';
import normalIcon from '../../assets/attributes/Normal_Attribute.svg';
import waterIcon from '../../assets/attributes/Water_Attribute.svg';
import './AttributeIcon.css';

const customIcons: Record<Attribute, string> = {
    [Attribute.AIR]: airIcon,
    [Attribute.DARK]: darkIcon,
    [Attribute.EARTH]: earthIcon,
    [Attribute.ELECTRIC]: electricIcon,
    [Attribute.FIRE]: fireIcon,
    [Attribute.LIGHT]: lightIcon,
    [Attribute.NORMAL]: normalIcon,
    [Attribute.WATER]: waterIcon,
};

export function AttributeIcon({ attribute = Attribute.NORMAL }: { attribute?: Attribute }) {
    const icon = customIcons[attribute];
    return <span aria-hidden="true" className="attribute-icon" style={{ maskImage: `url("${icon}")`, WebkitMaskImage: `url("${icon}")` }} />;
}

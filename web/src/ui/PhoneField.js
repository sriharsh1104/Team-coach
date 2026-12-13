import { jsx as _jsx } from "react/jsx-runtime";
import PhoneInput from 'react-phone-number-input';
import 'react-phone-number-input/style.css';
import { coercePhoneToE164 } from '../lib/phone';
export function PhoneField({ id, value, onChange, placeholder = 'Phone number', required, disabled, }) {
    const e164 = coercePhoneToE164(value) || undefined;
    return (_jsx(PhoneInput, { id: id, className: "phone-field", international: true, defaultCountry: "IN", countryCallingCodeEditable: false, placeholder: placeholder, value: e164, onChange: (next) => onChange(next ?? ''), required: required, disabled: disabled, numberInputProps: {
            autoComplete: 'tel-national',
            inputMode: 'tel',
        } }));
}

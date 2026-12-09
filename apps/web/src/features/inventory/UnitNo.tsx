/** 1点物の番号。本文と同じ大きさ・書体で、丸で囲む（①の字形に頼らない） */
export function UnitNo({ no }: { no: number }) {
  return (
    <span className="unit-no" role="img" aria-label={`${no}番`}>
      {no}
    </span>
  );
}
